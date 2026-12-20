#!/usr/bin/env node
import 'source-map-support/register';
import * as cdk from 'aws-cdk-lib';
import { KohraRelayStack } from '../lib/kohrarelay-stack';

const app = new cdk.App();

// Non-negotiable invariant: deploy 100% of resources in ap-south-1 (Mumbai)
new KohraRelayStack(app, 'KohraRelayStack', {
  env: {
    account: process.env.CDK_DEFAULT_ACCOUNT,
    region: 'ap-south-1',
  },
  description:
    'KohraRelay — Winter Hacks 2026 serverless fog train-connection rescue & bilingual family-relay platform (ap-south-1)',
});
