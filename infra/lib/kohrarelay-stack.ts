import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import { Construct } from 'constructs';
import * as dynamodb from 'aws-cdk-lib/aws-dynamodb';
import * as s3 from 'aws-cdk-lib/aws-s3';
import * as sns from 'aws-cdk-lib/aws-sns';
import * as subs from 'aws-cdk-lib/aws-sns-subscriptions';
import * as lambda from 'aws-cdk-lib/aws-lambda';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as sfn from 'aws-cdk-lib/aws-stepfunctions';
import * as tasks from 'aws-cdk-lib/aws-stepfunctions-tasks';
import * as apigwv2 from 'aws-cdk-lib/aws-apigatewayv2';
import { HttpLambdaIntegration } from 'aws-cdk-lib/aws-apigatewayv2-integrations';
import * as appsync from 'aws-cdk-lib/aws-appsync';
import * as scheduler from 'aws-cdk-lib/aws-scheduler';
import * as cloudwatch from 'aws-cdk-lib/aws-cloudwatch';

/**
 * KohraRelayStack — All 12 serverless AWS cloud services in ap-south-1 (Mumbai)
 *
 * Forensic audit fixes baked directly into this stack:
 *  - ZERO reserved/provisioned Lambda concurrency (fresh-account limit = 10).
 *  - API Gateway default-stage throttling (10 req/s, burst 20) as runaway cost guard.
 *  - Bedrock Global CRIS 3-ARN IAM policy (including empty-region `bedrock:::foundation-model/...`).
 *  - Non-circular Step Functions callback IAM: StartExecution scoped to `KohraRelay*`, SendTaskSuccess/Failure scoped to `*`.
 *  - Explicit `resultPath` on EVERY Step Functions task and `.addCatch(...)` (including GenerateRescuePlanAndVoice).
 *  - Python 3.12 ARM64 pinned strictly for `cedarpy>=4.12.2` manylinux2014_aarch64 wheel.
 *  - AppSync Events `httpDns`, `realtimeDns`, and `apiKeys['Default'].attrApiKey` (90-day expiry) exported cleanly.
 *  - 5-widget CloudWatch Ops dashboard (`KohraRelay-Ops`).
 */
export class KohraRelayStack extends cdk.Stack {
  constructor(scope: Construct, id: string, props?: cdk.StackProps) {
    super(scope, id, props);

    const ackTimeoutSec = Number(this.node.tryGetContext('ackTimeoutSec') ?? 90);
    const alertEmail = this.node.tryGetContext('alertEmail') as string | undefined;
    const rawSched = this.node.tryGetContext('enableScheduler');
    const enableScheduler = rawSched !== false && rawSched !== 'false';
    const allowedOrigins = [
      'https://main.d63d1fshq3nyp.amplifyapp.com',
      'http://localhost:5173',
      'http://127.0.0.1:5173',
    ];

    // 1. DynamoDB single-table (on-demand PAY_PER_REQUEST, 7-day TTL, GSI1 active poller)
    const table = new dynamodb.Table(this, 'KohraRelayTable', {
      tableName: 'KohraRelayTable',
      partitionKey: { name: 'PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'SK', type: dynamodb.AttributeType.STRING },
      billingMode: dynamodb.BillingMode.PAY_PER_REQUEST,
      timeToLiveAttribute: 'ttl',
      removalPolicy: cdk.RemovalPolicy.DESTROY,
    });
    table.addGlobalSecondaryIndex({
      indexName: 'GSI1',
      partitionKey: { name: 'GSI1PK', type: dynamodb.AttributeType.STRING },
      sortKey: { name: 'GSI1SK', type: dynamodb.AttributeType.STRING },
      projectionType: dynamodb.ProjectionType.ALL,
    });

    // 2. Private S3 Audio Vault (Polly Kajal EN/HI MP3s, 7-day lifecycle expiry)
    const audioBucket = new s3.Bucket(this, 'KohraRelayAudioVault', {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      encryption: s3.BucketEncryption.S3_MANAGED,
      enforceSSL: true,
      cors: [
        {
          allowedMethods: [s3.HttpMethods.GET, s3.HttpMethods.HEAD],
          allowedOrigins,
          allowedHeaders: ['range'],
          maxAge: 3600,
        },
      ],
      lifecycleRules: [{ expiration: cdk.Duration.days(7) }],
      removalPolicy: cdk.RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });

    // 3. SNS Alert Topic (optional email confirmation via `-c alertEmail=...`)
    const alertsTopic = new sns.Topic(this, 'KohraRelayAlerts', {
      displayName: 'KohraRelay Winter Fog Rescue Alerts',
    });
    if (alertEmail && alertEmail.includes('@')) {
      alertsTopic.addSubscription(new subs.EmailSubscription(alertEmail));
    }

    // 4. AppSync Events API (IAM publish from Lambdas; API_KEY strictly for browser subscribe)
    const eventApi = new appsync.EventApi(this, 'KohraRelayEventApi', {
      apiName: 'kohrarelay-events',
      authorizationConfig: {
        authProviders: [
          {
            authorizationType: appsync.AppSyncAuthorizationType.API_KEY,
            apiKeyConfig: {
              name: 'Default',
              expires: cdk.Expiration.after(cdk.Duration.days(90)),
            },
          },
          {
            authorizationType: appsync.AppSyncAuthorizationType.IAM,
          },
        ],
        connectionAuthModeTypes: [appsync.AppSyncAuthorizationType.API_KEY],
        defaultPublishAuthModeTypes: [appsync.AppSyncAuthorizationType.IAM],
        defaultSubscribeAuthModeTypes: [appsync.AppSyncAuthorizationType.API_KEY],
      },
    });
    eventApi.addChannelNamespace('trips');

    const appSyncApiKey = eventApi.apiKeys['Default']?.attrApiKey ?? '';

    // Shared Lambda asset (bundle Python deps via Dockerfile/pip for ARM64 CPython 3.12)
    // See README.md for bundling command:
    //   pip install --target backend/build/python --platform manylinux2014_aarch64 \
    //     --implementation cp --python-version 3.12 --only-binary=:all: -r backend/requirements.txt
    const backendDir = __dirname.includes(`${path.sep}dist${path.sep}`)
      ? path.resolve(__dirname, '../../../backend')
      : path.resolve(__dirname, '../../backend');
    const backendCode = lambda.Code.fromAsset(backendDir, {
      followSymlinks: cdk.SymlinkFollowMode.NEVER,
      exclude: [
        '.venv',
        '.venv/**',
        '.pytest_cache',
        '.pytest_cache/**',
        '__pycache__',
        '**/__pycache__',
        '**/__pycache__/**',
        '*.pyc',
        '**/*.pyc',
        'tests',
        'tests/**',
        'requirements-dev.txt',
        '.agents',
        '.agents/**',
        '.github',
        '.github/**',
        '.vscode',
        '.vscode/**',
        '.mcp.json',
        '.coderabbit.yaml',
        'scripts',
        'scripts/**',
        '.env',
        '.env.*',
        '!.env.example',
        '.DS_Store',
        'Thumbs.db',
      ],
      ignoreMode: cdk.IgnoreMode.DOCKER,
    });

    const commonEnv: Record<string, string> = {
      TABLE_NAME: table.tableName,
      AUDIO_BUCKET: audioBucket.bucketName,
      ALERTS_TOPIC_ARN: alertsTopic.topicArn,
      APPSYNC_HTTP_DOMAIN: eventApi.httpDns,
      APPSYNC_AUTH_MODE: 'IAM',
      ALLOWED_ORIGINS: allowedOrigins.join(','),
      BEDROCK_PRIMARY_MODEL: 'global.amazon.nova-2-lite-v1:0',
      BEDROCK_FALLBACK_MODEL: 'apac.amazon.nova-lite-v1:0',
      ACK_TIMEOUT_SEC: String(ackTimeoutSec),
      PYTHONPATH: '/var/task/src:/var/task/build/python',
    };

    const makeFn = (
      fnId: string,
      handler: string,
      timeoutSec = 30,
      extraEnv: Record<string, string> = {},
    ): lambda.Function => {
      const fn = new lambda.Function(this, fnId, {
        runtime: lambda.Runtime.PYTHON_3_12,
        architecture: lambda.Architecture.ARM_64,
        handler,
        code: backendCode,
        memorySize: 512,
        timeout: cdk.Duration.seconds(timeoutSec),
        environment: { ...commonEnv, ...extraEnv },
        // NOTE: Intentionally NO reservedConcurrentExecutions / provisionedConcurrency
        // to prevent CloudFormation rollback on fresh AWS accounts (limit = 10).
      });
      table.grantReadWriteData(fn);
      fn.addToRolePolicy(
        new iam.PolicyStatement({
          actions: ['cloudwatch:PutMetricData'],
          resources: ['*'],
          conditions: { StringEquals: { 'cloudwatch:namespace': 'KohraRelay' } },
        }),
      );
      return fn;
    };

    // 5. Step Functions Task Lambdas
    const generatePlanFn = makeFn(
      'GeneratePlanAndVoiceFn',
      'kohrarelay.handlers.sfn_tasks_handler.generate_rescue_plan_and_voice',
      60,
    );
    audioBucket.grantPut(generatePlanFn);
    generatePlanFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['polly:SynthesizeSpeech'],
        resources: ['*'],
      }),
    );
    // Audit Fix #5: ALL THREE Bedrock Global CRIS ARN patterns (including empty region!)
    generatePlanFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['bedrock:InvokeModel', 'bedrock:InvokeModelWithResponseStream'],
        resources: [
          `arn:aws:bedrock:*:${this.account}:inference-profile/*`,
          'arn:aws:bedrock:*::foundation-model/amazon.nova-*',
          'arn:aws:bedrock:::foundation-model/amazon.nova-*',
        ],
      }),
    );

    const notifyPassengerFn = makeFn(
      'NotifyPassengerFn',
      'kohrarelay.handlers.sfn_tasks_handler.notify_passenger_wait_for_ack',
    );
    alertsTopic.grantPublish(notifyPassengerFn);
    eventApi.grantPublish(notifyPassengerFn);
    notifyPassengerFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['states:SendTaskFailure'],
        resources: ['*'],
      }),
    );

    const escalateFamilyFn = makeFn(
      'EscalateFamilyFn',
      'kohrarelay.handlers.sfn_tasks_handler.escalate_to_family_wait_for_ack',
    );
    alertsTopic.grantPublish(escalateFamilyFn);
    eventApi.grantPublish(escalateFamilyFn);
    escalateFamilyFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['states:SendTaskFailure'],
        resources: ['*'],
      }),
    );

    const failsafeFn = makeFn(
      'FailsafeBroadcastFn',
      'kohrarelay.handlers.sfn_tasks_handler.failsafe_broadcast_all',
    );
    alertsTopic.grantPublish(failsafeFn);
    eventApi.grantPublish(failsafeFn);

    const closeIncidentFn = makeFn(
      'CloseRescueIncidentFn',
      'kohrarelay.handlers.sfn_tasks_handler.close_rescue_incident',
    );
    eventApi.grantPublish(closeIncidentFn);

    // 6. Standard Step Functions 5-State Workflow (explicit resultPath & CedarDeniedError short-circuit!)
    const closeTask = new tasks.LambdaInvoke(this, 'CloseRescueIncident', {
      lambdaFunction: closeIncidentFn,
      payloadResponseOnly: true,
      resultPath: '$.closeResult',
    });

    const failsafeInvoke = new tasks.LambdaInvoke(this, 'FailsafeBroadcastAll', {
      lambdaFunction: failsafeFn,
      payloadResponseOnly: true,
      resultPath: '$.failsafeResult',
    });
    failsafeInvoke.addCatch(closeTask, {
      errors: ['States.ALL'],
      resultPath: '$.failsafeError',
    });
    const failsafeTask = failsafeInvoke.next(closeTask);

    const escalateToFamilyTask = new tasks.LambdaInvoke(this, 'EscalateToFamilyWaitForAck', {
      lambdaFunction: escalateFamilyFn,
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      payload: sfn.TaskInput.fromObject({
        taskToken: sfn.JsonPath.taskToken,
        tripId: sfn.JsonPath.stringAt('$.tripId'),
        rescueId: sfn.JsonPath.stringAt('$.rescueId'),
        planResult: sfn.JsonPath.objectAt('$.planResult'),
      }),
      taskTimeout: sfn.Timeout.duration(cdk.Duration.seconds(180)),
      resultPath: '$.escalationResult',
    });
    escalateToFamilyTask.addCatch(closeTask, {
      errors: ['CedarDeniedError'],
      resultPath: '$.cedarDenied',
    });
    escalateToFamilyTask.addCatch(failsafeTask, {
      errors: ['States.ALL'],
      resultPath: '$.escalationError',
    });
    escalateToFamilyTask.next(closeTask);

    const notifyPassengerTask = new tasks.LambdaInvoke(this, 'NotifyPassengerWaitForAck', {
      lambdaFunction: notifyPassengerFn,
      integrationPattern: sfn.IntegrationPattern.WAIT_FOR_TASK_TOKEN,
      payload: sfn.TaskInput.fromObject({
        taskToken: sfn.JsonPath.taskToken,
        tripId: sfn.JsonPath.stringAt('$.tripId'),
        rescueId: sfn.JsonPath.stringAt('$.rescueId'),
        planResult: sfn.JsonPath.objectAt('$.planResult'),
      }),
      taskTimeout: sfn.Timeout.duration(cdk.Duration.seconds(ackTimeoutSec)),
      resultPath: '$.ackResult',
    });
    notifyPassengerTask.addCatch(closeTask, {
      errors: ['CedarDeniedError'],
      resultPath: '$.cedarDenied',
    });
    notifyPassengerTask.addCatch(escalateToFamilyTask, {
      errors: ['States.Timeout'],
      resultPath: '$.passengerTimeout',
    });
    notifyPassengerTask.addCatch(failsafeTask, {
      errors: ['States.ALL'],
      resultPath: '$.notifyError',
    });
    notifyPassengerTask.next(closeTask);

    const generatePlanTask = new tasks.LambdaInvoke(this, 'GenerateRescuePlanAndVoice', {
      lambdaFunction: generatePlanFn,
      payloadResponseOnly: true,
      resultPath: '$.planResult',
    });
    generatePlanTask.addCatch(failsafeTask, {
      errors: ['States.ALL'],
      resultPath: '$.planError',
    });
    generatePlanTask.next(notifyPassengerTask);

    const rescueStateMachine = new sfn.StateMachine(this, 'KohraRelayRescueStateMachine', {
      stateMachineName: 'KohraRelayRescueStateMachine',
      stateMachineType: sfn.StateMachineType.STANDARD,
      definitionBody: sfn.DefinitionBody.fromChainable(generatePlanTask),
      timeout: cdk.Duration.minutes(30),
    });

    // 7. API Lambda (non-circular wildcard ARN for SendTaskSuccess/Failure!)
    const stateMachineWildcardArn = `arn:aws:states:${this.region}:${this.account}:stateMachine:KohraRelay*`;
    const apiFn = makeFn('KohraRelayApiFn', 'kohrarelay.handlers.api_handler.handler', 30, {
      RESCUE_STATE_MACHINE_ARN: stateMachineWildcardArn.replace(
        'KohraRelay*',
        'KohraRelayRescueStateMachine',
      ),
    });
    eventApi.grantPublish(apiFn);
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['s3:GetObject'],
        resources: [audioBucket.arnForObjects('audio/*')],
      }),
    );
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['states:StartExecution'],
        resources: [stateMachineWildcardArn],
      }),
    );
    // AWS Step Functions requires Resource: '*' for task token callbacks.
    apiFn.addToRolePolicy(
      new iam.PolicyStatement({
        actions: ['states:SendTaskSuccess', 'states:SendTaskFailure'],
        resources: ['*'],
      }),
    );

    // 8. API Gateway HTTP API v2 with default-stage throttling (Audit Fix #8)
    const httpApi = new apigwv2.HttpApi(this, 'KohraRelayHttpApi', {
      apiName: 'kohrarelay-http-api',
      corsPreflight: {
        allowOrigins: allowedOrigins,
        allowHeaders: ['content-type', 'authorization'],
        allowMethods: [
          apigwv2.CorsHttpMethod.GET,
          apigwv2.CorsHttpMethod.POST,
          apigwv2.CorsHttpMethod.OPTIONS,
        ],
      },
    });
    const apiIntegration = new HttpLambdaIntegration('ApiLambdaIntegration', apiFn);

    httpApi.addRoutes({
      path: '/demo/replay-dec17',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}',
      methods: [apigwv2.HttpMethod.GET],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}/step',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}/acknowledge',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/health',
      methods: [apigwv2.HttpMethod.GET],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}/sweep',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}/policy-matrix',
      methods: [apigwv2.HttpMethod.GET],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}/policy-probe',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });
    httpApi.addRoutes({
      path: '/trips/{tripId}/contract',
      methods: [apigwv2.HttpMethod.POST],
      integration: apiIntegration,
    });

    const defaultStage = httpApi.defaultStage?.node.defaultChild as apigwv2.CfnStage | undefined;
    if (defaultStage) {
      defaultStage.defaultRouteSettings = {
        throttlingRateLimit: 10,
        throttlingBurstLimit: 20,
      };
    }

    // 9. EventBridge Scheduler periodic poller (GSI1 query — zero DynamoDB scans)
    const monitorFn = makeFn('CorridorMonitorFn', 'kohrarelay.handlers.monitor_handler.handler', 60);
    if (enableScheduler) {
      const schedulerRole = new iam.Role(this, 'SchedulerInvokeRole', {
        assumedBy: new iam.ServicePrincipal('scheduler.amazonaws.com'),
      });
      monitorFn.grantInvoke(schedulerRole);

      new scheduler.CfnSchedule(this, 'CorridorPollSchedule', {
        name: 'KohraRelayCorridorPoll',
        flexibleTimeWindow: { mode: 'OFF' },
        scheduleExpression: 'rate(15 minutes)',
        state: 'ENABLED',
        target: {
          arn: monitorFn.functionArn,
          roleArn: schedulerRole.roleArn,
        },
      });
    }

    // 10. 5-Widget CloudWatch Ops Dashboard (`KohraRelay-Ops`)
    const dashboard = new cloudwatch.Dashboard(this, 'KohraRelayOpsDashboard', {
      dashboardName: 'KohraRelay-Ops',
    });
    dashboard.addWidgets(
      new cloudwatch.GraphWidget({
        title: 'Lambda Invocations & Errors',
        left: [apiFn.metricInvocations(), generatePlanFn.metricInvocations(), monitorFn.metricInvocations()],
        right: [
          apiFn.metricErrors(),
          generatePlanFn.metricErrors(),
          notifyPassengerFn.metricErrors(),
          escalateFamilyFn.metricErrors(),
          failsafeFn.metricErrors(),
          closeIncidentFn.metricErrors(),
          monitorFn.metricErrors(),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'Step Functions Executions & Timeouts',
        left: [
          rescueStateMachine.metricStarted(),
          rescueStateMachine.metricSucceeded(),
        ],
        right: [
          rescueStateMachine.metricTimedOut(),
          rescueStateMachine.metricFailed(),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'Bedrock Plan Source Counts',
        left: [
          new cloudwatch.Metric({
            namespace: 'KohraRelay',
            metricName: 'BedrockPlanSource',
            dimensionsMap: { PlanSource: 'bedrock_nova_2_lite' },
            statistic: 'Sum',
          }),
          new cloudwatch.Metric({
            namespace: 'KohraRelay',
            metricName: 'BedrockPlanSource',
            dimensionsMap: { PlanSource: 'bedrock_nova_lite_1' },
            statistic: 'Sum',
          }),
          new cloudwatch.Metric({
            namespace: 'KohraRelay',
            metricName: 'BedrockPlanSource',
            dimensionsMap: { PlanSource: 'deterministic_fallback_bedrock_unavailable' },
            statistic: 'Sum',
          }),
          new cloudwatch.Metric({
            namespace: 'KohraRelay',
            metricName: 'BedrockPlanSource',
            dimensionsMap: { PlanSource: 'deterministic_fallback_unverified_output' },
            statistic: 'Sum',
          }),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'Cedar Policy ALLOW / DENY Counts',
        left: [
          new cloudwatch.Metric({
            namespace: 'KohraRelay',
            metricName: 'CedarDecision',
            dimensionsMap: { Decision: 'ALLOW' },
            statistic: 'Sum',
          }),
          new cloudwatch.Metric({
            namespace: 'KohraRelay',
            metricName: 'CedarDecision',
            dimensionsMap: { Decision: 'DENY' },
            statistic: 'Sum',
          }),
        ],
      }),
      new cloudwatch.GraphWidget({
        title: 'Corridor Visibility (m) — Monitor Poller',
        width: 24,
        left: [
          new cloudwatch.MathExpression({
            expression: "SEARCH('{KohraRelay,HubCode} MetricName=\"CorridorVisibilityM\"', 'Average', 900)",
            label: 'Corridor Visibility (m)',
            period: cdk.Duration.minutes(15),
            usingMetrics: {},
          }),
        ],
      }),
    );

    // Exports for frontend/.env.production & live smoke verification
    new cdk.CfnOutput(this, 'HttpApiUrl', { value: httpApi.apiEndpoint });
    new cdk.CfnOutput(this, 'AppSyncHttpDomain', { value: eventApi.httpDns });
    new cdk.CfnOutput(this, 'AppSyncRealtimeDomain', { value: eventApi.realtimeDns });
    new cdk.CfnOutput(this, 'AppSyncApiKey', { value: appSyncApiKey });
    new cdk.CfnOutput(this, 'StateMachineArn', { value: rescueStateMachine.stateMachineArn });
    new cdk.CfnOutput(this, 'AudioVaultBucket', { value: audioBucket.bucketName });
    new cdk.CfnOutput(this, 'DynamoTableName', { value: table.tableName });
    new cdk.CfnOutput(this, 'AlertsTopicArn', { value: alertsTopic.topicArn });
  }
}
