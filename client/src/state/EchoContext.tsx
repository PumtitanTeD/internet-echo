import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { api } from '../api/client';
import type {
  CooldownInfo,
  EchoState,
  EditResponse,
  LastChange,
  PublicUser,
  SeasonSummary,
  StateResponse,
} from '../types';
import { useAuth } from './AuthContext';
import { useToast } from './ToastContext';

export type ConnectionState = 'connecting' | 'online' | 'offline';

interface EchoContextValue {
  season: SeasonSummary | null;
  echo: EchoState | null;
  cooldownSeconds: number;
  cooldownRemaining: number;
  connection: ConnectionState;
  serverTime: string | null;
  lastChange: LastChange | null;
  loading: boolean;
  refresh: () => Promise<void>;
  applyEditResult: (result: EditResponse) => void;
}

const EchoContext = createContext<EchoContextValue | null>(null);

export function EchoProvider({ children }: { children: ReactNode }) {
  const auth = useAuth();
  const authRef = useRef(auth);
  const { notify } = useToast();

  const [season, setSeason] = useState<SeasonSummary | null>(null);
  const [echo, setEcho] = useState<EchoState | null>(null);
  const [cooldown, setCooldown] = useState<CooldownInfo | null>(null);
  const [remaining, setRemaining] = useState(0);
  const [connection, setConnection] = useState<ConnectionState>('connecting');
  const [serverTime, setServerTime] = useState<string | null>(null);
  const [lastChange, setLastChange] = useState<LastChange | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    authRef.current = auth;
  }, [auth]);

  const syncCooldown = useCallback((info: CooldownInfo | null) => {
    setCooldown(info);
    setRemaining(info?.remaining ?? 0);
  }, []);

  const applyState = useCallback(
    (data: StateResponse) => {
      setSeason(data.season ?? null);
      setEcho(data.echo ?? null);
      syncCooldown(data.cooldown ?? null);
      setServerTime(data.serverTime);
      setLoading(false);
    },
    [syncCooldown],
  );

  const refresh = useCallback(async () => {
    const data = await api.state();
    applyState(data);
  }, [applyState]);

  useEffect(() => {
    let active = true;
    api
      .state()
      .then((data) => {
        if (active) applyState(data);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [applyState]);

  useEffect(() => {
    const id = window.setInterval(() => {
      setRemaining((current) => (current > 0 ? current - 1 : 0));
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const userId = auth.user?.id ?? null;
  const firstUserEffect = useRef(true);
  useEffect(() => {
    if (firstUserEffect.current) {
      firstUserEffect.current = false;
      return;
    }
    void refresh().catch(() => {});
  }, [userId, refresh]);

  // If the tab was backgrounded or the socket silently died, refetch on return.
  useEffect(() => {
    const onVisible = (): void => {
      if (document.visibilityState === 'visible') {
        void refresh().catch(() => {});
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [refresh]);

  const applyEditResult = useCallback(
    (result: EditResponse) => {
      setEcho(result.echo);
      setSeason((current) =>
        current
          ? {
              ...current,
              version: result.echo.version,
              wordCount: result.echo.words.length,
              sentence: result.echo.words.join(' '),
            }
          : current,
      );
      syncCooldown(result.cooldown);
      setLastChange({
        version: result.echo.version,
        position: result.revision.position,
        operation: result.revision.operation,
        actor: result.revision.actor,
      });
    },
    [syncCooldown],
  );

  useEffect(() => {
    let disposed = false;
    let socket: WebSocket | null = null;
    let retry = 0;
    let reconnectTimer = 0;

    const connect = (): void => {
      if (disposed) return;
      setConnection('connecting');
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      socket = new WebSocket(`${protocol}//${window.location.host}/ws`);

      socket.onopen = () => {
        retry = 0;
        setConnection('online');
      };

      socket.onmessage = (event) => {
        let message: {
          type?: string;
          payload?: any;
          serverTime?: string;
        } | null = null;
        try {
          message = JSON.parse(String(event.data));
        } catch {
          return;
        }
        if (!message?.type) return;
        const payload = message.payload ?? {};

        switch (message.type) {
          case 'hello': {
            setSeason(payload.season ?? null);
            setEcho(payload.echo ?? null);
            syncCooldown(payload.cooldown ?? null);
            setServerTime(payload.serverTime ?? message.serverTime ?? null);
            setLoading(false);
            const current = authRef.current.user;
            const incoming = (payload.user ?? null) as PublicUser | null;
            if (
              (current?.id ?? null) !== (incoming?.id ?? null) ||
              current?.status !== incoming?.status ||
              current?.role !== incoming?.role
            ) {
              void authRef.current.refresh();
            }
            break;
          }
          case 'echo.updated': {
            const nextEcho = payload.echo as EchoState | undefined;
            if (!nextEcho) break;
            setEcho(nextEcho);
            setSeason((current) =>
              current
                ? {
                    ...current,
                    version: nextEcho.version,
                    wordCount: nextEcho.words.length,
                    sentence: nextEcho.words.join(' '),
                  }
                : current,
            );
            setLastChange({
              version: nextEcho.version,
              position: payload.revision?.position ?? null,
              operation: payload.revision?.operation ?? 'replace',
              actor: payload.revision?.actor ?? null,
            });
            break;
          }
          case 'season.closed': {
            setSeason(null);
            setEcho(null);
            syncCooldown(null);
            setLastChange(null);
            notify('SEASON CLOSED // archived to the timeline', 'warn');
            break;
          }
          case 'season.changed':
          case 'settings.updated': {
            void refresh().catch(() => {});
            break;
          }
          case 'user.updated': {
            void authRef.current.refresh();
            notify('ACCESS LEVEL UPDATED', 'warn');
            break;
          }
          case 'notice': {
            notify(String(payload.message ?? 'Server notice'), payload.level === 'error' ? 'error' : 'info');
            break;
          }
          case 'report.created': {
            if (authRef.current.user?.role === 'admin') {
              notify('NEW REPORT RECEIVED // review the queue', 'warn');
            }
            break;
          }
          default:
            break;
        }
      };

      socket.onclose = () => {
        if (disposed) return;
        setConnection('offline');
        const delay = Math.min(15_000, 800 * 2 ** retry);
        retry += 1;
        reconnectTimer = window.setTimeout(connect, delay);
      };

      socket.onerror = () => {
        socket?.close();
      };
    };

    connect();

    return () => {
      disposed = true;
      window.clearTimeout(reconnectTimer);
      socket?.close();
    };
  }, [notify, refresh, syncCooldown]);

  const cooldownSeconds = cooldown?.seconds ?? 0;

  const value = useMemo<EchoContextValue>(
    () => ({
      season,
      echo,
      cooldownSeconds,
      cooldownRemaining: remaining,
      connection,
      serverTime,
      lastChange,
      loading,
      refresh,
      applyEditResult,
    }),
    [
      season,
      echo,
      cooldownSeconds,
      remaining,
      connection,
      serverTime,
      lastChange,
      loading,
      refresh,
      applyEditResult,
    ],
  );

  return <EchoContext.Provider value={value}>{children}</EchoContext.Provider>;
}

export function useEcho(): EchoContextValue {
  const context = useContext(EchoContext);
  if (!context) throw new Error('useEcho must be used inside EchoProvider');
  return context;
}
