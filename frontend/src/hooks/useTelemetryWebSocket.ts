import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  NavigationPlan,
  TelemetryWSIncoming,
  TelemetryWSOutgoing,
  TransitionEvent,
  TripState,
  VehicleTelemetry,
} from '@/types/telemetry';

export type WebSocketStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export interface TelemetryNotificationMeta {
  transientState?: TripState | null;
  transitionEvent?: TransitionEvent | null;
  activePlan?: NavigationPlan | null;
}

interface UseTelemetryWebSocketOptions {
  tripId: string;
  enabled?: boolean;
  wsBaseUrl?: string;
  reconnectIntervalMs?: number;
  maxReconnectDelayMs?: number;
  onNotification?: (
    message: string,
    state: TripState,
    meta?: TelemetryNotificationMeta
  ) => void;
}

interface UseTelemetryWebSocketReturn {
  status: WebSocketStatus;
  telemetry: VehicleTelemetry | null;
  tripState: TripState;
  lastTransientState: TripState | null;
  lastTransitionEvent: TransitionEvent | null;
  activePlan: NavigationPlan | null;
  lastNotification: string | null;
  terminalDestinationIntact: boolean;
  sendTelemetry: (telemetry: VehicleTelemetry, resumeSignal?: boolean) => boolean;
  updateLocalTelemetry: (telemetry: VehicleTelemetry) => void;
  reconnect: () => void;
}

const DEFAULT_WS_BASE =
  (import.meta.env.VITE_WS_BASE_URL as string | undefined) ??
  (typeof window !== 'undefined' && window.location.hostname
    ? `ws://${window.location.hostname}:8000`
    : 'ws://127.0.0.1:8000');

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
  const [lastTransientState, setLastTransientState] = useState<TripState | null>(null);
  const [lastTransitionEvent, setLastTransitionEvent] = useState<TransitionEvent | null>(null);
  const [activePlan, setActivePlan] = useState<NavigationPlan | null>(null);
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

    const url = `${wsBaseUrl.replace(/\/$/, '')}/api/v1/trip/${encodeURIComponent(tripId)}/ws`;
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
          setLastTransientState(payload.transient_state ?? null);
          setLastTransitionEvent(payload.transition_event ?? null);
          if (payload.active_plan !== undefined) {
            setActivePlan(payload.active_plan ?? null);
          }
          if (typeof payload.terminal_destination_intact === 'boolean') {
            setTerminalDestinationIntact(payload.terminal_destination_intact);
          }
          const isMissed =
            payload.transition_event === 'MISSED_WAYPOINT_SKIPPED' ||
            payload.transient_state === 'MISSED_WAYPOINT_HANDLER';
          const effectiveNotif =
            payload.notification ?? (isMissed ? 'Stop Skipped. Rerouting directly.' : null);
          if (effectiveNotif) {
            setLastNotification(effectiveNotif);
            onNotificationRef.current?.(effectiveNotif, payload.state, {
              transientState: payload.transient_state,
              transitionEvent: payload.transition_event,
              activePlan: payload.active_plan,
            });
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
        action: 'TELEMETRY_UPDATE',
        payload: {
          telemetry: enriched,
          resume_signal: resumeSignal,
        },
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
    lastTransientState,
    lastTransitionEvent,
    activePlan,
    lastNotification,
    terminalDestinationIntact,
    sendTelemetry,
    updateLocalTelemetry,
    reconnect,
  };
}
