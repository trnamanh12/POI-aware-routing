import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  TelemetryWSIncoming,
  TelemetryWSOutgoing,
  TripState,
  VehicleTelemetry,
} from '@/types/telemetry';

export type WebSocketStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

interface UseTelemetryWebSocketOptions {
  tripId: string;
  enabled?: boolean;
  wsBaseUrl?: string;
  reconnectIntervalMs?: number;
  maxReconnectDelayMs?: number;
  onNotification?: (message: string, state: TripState) => void;
}

interface UseTelemetryWebSocketReturn {
  status: WebSocketStatus;
  telemetry: VehicleTelemetry | null;
  tripState: TripState;
  lastNotification: string | null;
  terminalDestinationIntact: boolean;
  sendTelemetry: (telemetry: VehicleTelemetry, resumeSignal?: boolean) => boolean;
  updateLocalTelemetry: (telemetry: VehicleTelemetry) => void;
  reconnect: () => void;
}

const DEFAULT_WS_BASE =
  (import.meta.env.VITE_WS_BASE_URL as string | undefined) ?? 'ws://localhost:8000';

export function useTelemetryWebSocket({
  tripId,
  enabled = true,
  wsBaseUrl = DEFAULT_WS_BASE,
  reconnectIntervalMs = 1500,
  maxReconnectDelayMs = 15000,
  onNotification,
}: UseTelemetryWebSocketOptions): UseTelemetryWebSocketReturn {
  const [status, setStatus] = useState<WebSocketStatus>('disconnected');
  const [telemetry, setTelemetry] = useState<VehicleTelemetry | null>(null);
  const [tripState, setTripState] = useState<TripState>('INIT');
  const [lastNotification, setLastNotification] = useState<string | null>(null);
  const [terminalDestinationIntact, setTerminalDestinationIntact] = useState<boolean>(true);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const isUnmountedRef = useRef<boolean>(false);
  const onNotificationRef = useRef(onNotification);
  const connectRef = useRef<() => void>(() => {});

  useEffect(() => {
    onNotificationRef.current = onNotification;
  }, [onNotification]);

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const connect = useCallback(() => {
    if (!enabled || isUnmountedRef.current || !tripId) return;

    clearReconnectTimer();

    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      if (
        wsRef.current.readyState === WebSocket.OPEN ||
        wsRef.current.readyState === WebSocket.CONNECTING
      ) {
        wsRef.current.close();
      }
    }

    const url = `${wsBaseUrl.replace(/\/$/, '')}/ws/trip/${encodeURIComponent(tripId)}`;
    queueMicrotask(() => {
      if (!isUnmountedRef.current) setStatus('connecting');
    });

    try {
      const ws = new WebSocket(url);
      wsRef.current = ws;

      ws.onopen = () => {
        if (isUnmountedRef.current) return;
        reconnectAttemptRef.current = 0;
        setStatus('connected');
      };

      ws.onmessage = (event: MessageEvent<string>) => {
        if (isUnmountedRef.current) return;
        try {
          const payload = JSON.parse(event.data) as TelemetryWSIncoming;
          if (payload.state) {
            setTripState(payload.state);
          }
          if (typeof payload.terminal_destination_intact === 'boolean') {
            setTerminalDestinationIntact(payload.terminal_destination_intact);
          }
          if (payload.notification) {
            setLastNotification(payload.notification);
            onNotificationRef.current?.(payload.notification, payload.state);
          }
        } catch {
          // Ignore malformed frames
        }
      };

      ws.onerror = () => {
        if (isUnmountedRef.current) return;
        setStatus('error');
      };

      ws.onclose = () => {
        if (isUnmountedRef.current) return;
        setStatus('disconnected');
        wsRef.current = null;

        if (enabled) {
          const delay = Math.min(
            reconnectIntervalMs * Math.pow(1.5, reconnectAttemptRef.current),
            maxReconnectDelayMs
          );
          reconnectAttemptRef.current += 1;
          reconnectTimerRef.current = window.setTimeout(() => {
            connectRef.current();
          }, delay);
        }
      };
    } catch {
      queueMicrotask(() => {
        if (!isUnmountedRef.current) setStatus('error');
      });
    }
  }, [enabled, tripId, wsBaseUrl, reconnectIntervalMs, maxReconnectDelayMs, clearReconnectTimer]);

  useEffect(() => {
    connectRef.current = connect;
  }, [connect]);

  useEffect(() => {
    isUnmountedRef.current = false;
    if (enabled) {
      connect();
    } else {
      clearReconnectTimer();
      wsRef.current?.close();
      wsRef.current = null;
    }

    return () => {
      isUnmountedRef.current = true;
      clearReconnectTimer();
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [enabled, connect, clearReconnectTimer]);

  const updateLocalTelemetry = useCallback((nextTelemetry: VehicleTelemetry) => {
    setTelemetry({
      ...nextTelemetry,
      timestamp: nextTelemetry.timestamp ?? Date.now() / 1000,
    });
  }, []);

  const sendTelemetry = useCallback(
    (nextTelemetry: VehicleTelemetry, resumeSignal = false): boolean => {
      const enriched: VehicleTelemetry = {
        ...nextTelemetry,
        timestamp: nextTelemetry.timestamp ?? Date.now() / 1000,
      };
      setTelemetry(enriched);

      const ws = wsRef.current;
      if (!ws || ws.readyState !== WebSocket.OPEN) {
        return false;
      }

      const outgoing: TelemetryWSOutgoing = {
        telemetry: enriched,
        resume_signal: resumeSignal,
      };
      ws.send(JSON.stringify(outgoing));
      return true;
    },
    []
  );

  const reconnect = useCallback(() => {
    reconnectAttemptRef.current = 0;
    connect();
  }, [connect]);

  return {
    status: enabled ? status : 'disconnected',
    telemetry,
    tripState,
    lastNotification,
    terminalDestinationIntact,
    sendTelemetry,
    updateLocalTelemetry,
    reconnect,
  };
}
