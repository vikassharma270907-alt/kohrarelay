/**
 * AWS AppSync Events native browser WebSocket client (Audit fix #7 + hardened).
 *
 * CRITICAL CONTRACT:
 *  - `host` inside header-<base64url> MUST be HTTP_DOMAIN (NOT REALTIME_DOMAIN).
 *  - base64url replaces `+` -> `-`, `/` -> `_`, and strips `=`.
 *  - Reports `connected` ONLY after `subscribe_success` confirms channel subscription.
 *  - Handles `connection_error`, `subscribe_error`, and `error` frames cleanly.
 *  - Handshake timeout on `onopen`, exponential backoff reconnect with jitter,
 *    and 250ms event debounce to avoid bursting 10 rps API Gateway.
 */

export interface AppSyncWsConfig {
  httpDomain: string;
  realtimeDomain: string;
  apiKey: string;
  tripId: string;
  onEvent: (payload: Record<string, unknown>) => void;
  onStatus?: (status: 'connecting' | 'connected' | 'reconnecting' | 'disabled') => void;
}

function base64UrlEncode(input: string): string {
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function sanitizeChannelId(tripId: string): string {
  const cleaned = tripId.trim().replace(/[^A-Za-z0-9_-]+/g, '_').replace(/^_+|_+$/g, '');
  return encodeURIComponent(cleaned.slice(0, 64) || 'unknown');
}

export function connectAppSyncEvents(cfg: AppSyncWsConfig): () => void {
  if (!cfg.httpDomain || !cfg.realtimeDomain || !cfg.apiKey || !cfg.tripId) {
    cfg.onStatus?.('disabled');
    return () => undefined;
  }
  const safeChannelId = sanitizeChannelId(cfg.tripId);
  const MAX_AUTH_ERRORS = 5;
  let fatalAuthErrors = 0;

  let ws: WebSocket | null = null;
  let closedByUser = false;
  let watchdogTimer: number | null = null;
  let handshakeTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let debounceTimer: number | null = null;
  let timeoutMs = 300000;
  let retryAttempt = 0;
  let activeSubId: string | null = null;
  let lastPayload: Record<string, unknown> = {};

  const clearTimers = () => {
    if (watchdogTimer !== null) {
      window.clearTimeout(watchdogTimer);
      watchdogTimer = null;
    }
    if (handshakeTimer !== null) {
      window.clearTimeout(handshakeTimer);
      handshakeTimer = null;
    }
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (debounceTimer !== null) {
      window.clearTimeout(debounceTimer);
      debounceTimer = null;
    }
  };

  const resetWatchdog = () => {
    if (watchdogTimer !== null) window.clearTimeout(watchdogTimer);
    watchdogTimer = window.setTimeout(() => {
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    }, timeoutMs + 5000);
  };

  const scheduleEventFlush = (payload: Record<string, unknown>) => {
    lastPayload = payload;
    if (debounceTimer !== null) return;
    debounceTimer = window.setTimeout(() => {
      debounceTimer = null;
      cfg.onEvent(lastPayload);
    }, 250);
  };

  const scheduleReconnect = () => {
    if (closedByUser || reconnectTimer !== null) return;
    cfg.onStatus?.('reconnecting');
    const baseDelay = Math.min(20000, 1500 * Math.pow(2, retryAttempt));
    const jitter = Math.floor(Math.random() * baseDelay * 0.3);
    retryAttempt = Math.min(retryAttempt + 1, 6);
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, baseDelay + jitter);
  };

  const connect = () => {
    if (closedByUser) return;
    cfg.onStatus?.(retryAttempt === 0 ? 'connecting' : 'reconnecting');
    const authHeader = {
      host: cfg.httpDomain,
      'x-api-key': cfg.apiKey,
    };
    const subprotocols = [
      'aws-appsync-event-ws',
      `header-${base64UrlEncode(JSON.stringify(authHeader))}`,
    ];
    const socket = new WebSocket(`wss://${cfg.realtimeDomain}/event/realtime`, subprotocols);
    ws = socket;

    const isCurrent = () => !closedByUser && ws === socket;

    socket.onopen = () => {
      if (!isCurrent()) return;
      if (handshakeTimer !== null) window.clearTimeout(handshakeTimer);
      handshakeTimer = window.setTimeout(() => {
        if (isCurrent() && socket.readyState === WebSocket.OPEN) {
          socket.close();
        }
      }, 10000);
      if (socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: 'connection_init' }));
      }
    };

    socket.onmessage = (evt) => {
      if (!isCurrent()) return;
      try {
        const msg = JSON.parse(String(evt.data));
        if (msg.type === 'connection_ack') {
          if (handshakeTimer !== null) {
            window.clearTimeout(handshakeTimer);
            handshakeTimer = null;
          }
          timeoutMs = Number(msg.connectionTimeoutMs || 300000);
          resetWatchdog();
          activeSubId =
            typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
              ? crypto.randomUUID()
              : `sub-${Date.now()}`;
          if (socket.readyState === WebSocket.OPEN) {
            socket.send(
              JSON.stringify({
                type: 'subscribe',
                id: activeSubId,
                channel: `/trips/${safeChannelId}`,
                authorization: {
                  'x-api-key': cfg.apiKey,
                  host: cfg.httpDomain,
                },
              }),
            );
          }
        } else if (msg.type === 'subscribe_success') {
          if (!activeSubId || msg.id === activeSubId) {
            retryAttempt = 0;
            fatalAuthErrors = 0;
            resetWatchdog();
            cfg.onStatus?.('connected');
          }
        } else if (
          msg.type === 'connection_error' ||
          msg.type === 'subscribe_error' ||
          msg.type === 'error'
        ) {
          fatalAuthErrors += 1;
          if (fatalAuthErrors >= MAX_AUTH_ERRORS) {
            closedByUser = true;
            clearTimers();
            cfg.onStatus?.('disabled');
            socket.close();
            return;
          }
          cfg.onStatus?.('reconnecting');
          socket.close();
        } else if (msg.type === 'ka') {
          resetWatchdog();
        } else if (msg.type === 'data' && msg.event !== undefined) {
          resetWatchdog();
          const items = Array.isArray(msg.event) ? msg.event : [msg.event];
          for (const rawItem of items) {
            try {
              const parsed = typeof rawItem === 'string' ? JSON.parse(rawItem) : rawItem;
              if (parsed && typeof parsed === 'object') {
                scheduleEventFlush(parsed as Record<string, unknown>);
              }
            } catch {
              // ignore malformed event frame
            }
          }
        }
      } catch {
        // ignore non-JSON frame
      }
    };

    socket.onclose = () => {
      if (ws !== socket) return;
      activeSubId = null;
      ws = null;
      if (watchdogTimer !== null) {
        window.clearTimeout(watchdogTimer);
        watchdogTimer = null;
      }
      if (handshakeTimer !== null) {
        window.clearTimeout(handshakeTimer);
        handshakeTimer = null;
      }
      if (!closedByUser) {
        scheduleReconnect();
      }
    };

    socket.onerror = () => {
      if (isCurrent()) {
        socket.close();
      }
    };
  };

  connect();

  return () => {
    closedByUser = true;
    activeSubId = null;
    clearTimers();
    if (ws) {
      const socket = ws;
      ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onclose = null;
      socket.onerror = null;
      socket.close();
    }
  };
}
