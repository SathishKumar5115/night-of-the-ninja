import { useCallback, useEffect, useRef, useState } from 'react';
import PartySocket from 'partysocket';
import type {
  ClientMessage,
  GameAction,
  PlayerGameView,
  ServerMessage,
  TestTableMeta,
  WaitingGuestInfo,
} from '@notn/shared';
import {
  formatDailyLimitMessage,
  ROOMS_UNAVAILABLE_MESSAGE,
} from '../lib/limit-message.js';
import { getOrCreateSessionToken } from '../lib/session.js';

export type ConnectionStatus = 'connecting' | 'connected' | 'disconnected';

export interface UseGameRoomResult {
  view: PlayerGameView | null;
  playerId: string | null;
  rejoinCode: string | null;
  waitingGuests: WaitingGuestInfo[];
  status: ConnectionStatus;
  /** True after the player taps a step action until a new view (or error) arrives from the server */
  actionPending: boolean;
  error: string | null;
  errorCode: string | null;
  kickedReason: string | null;
  replacedReason: string | null;
  roomClosedReason: string | null;
  alreadyInRoomCode: string | null;
  alreadyInRoomMessage: string | null;
  connectionError: string | null;
  connectionErrorCode: string | null;
  testMeta: TestTableMeta | null;
  secondsLeft: number | null;
  sendAction: (action: GameAction) => boolean;
  sendTestMessage: (
    msg: Extract<
      ClientMessage,
      {
        type:
          | 'TEST_ADD_BOT'
          | 'TEST_REMOVE_BOT'
          | 'TEST_SET_SEAT'
          | 'TEST_SET_BOT_MODE'
          | 'TEST_STEP_BOTS'
          | 'TEST_RUN_TO_NEXT_ROUND';
      }
    >,
  ) => void;
  claimSeatWithRejoinCode: (code: string) => void;
  reassignSeat: (targetPlayerId: string, targetConnectionId: string) => void;
  reclaimHere: () => void;
  retryConnection: () => void;
  clearError: () => void;
}

function isStepAlreadySubmittedInView(view: PlayerGameView): boolean {
  const pr = view.prompt;
  if (!pr) return false;
  if (pr.kind === 'HOUSE_VIEW') return pr.ready;
  if (pr.kind === 'DRAFT_PICK') return pr.alreadyPicked;
  if (pr.kind === 'DECLARE_PHASE') return !pr.canAct || pr.alreadyDeclared;
  return false;
}

export function useGameRoom(
  roomCode: string | null,
  playerName: string,
  initialRejoinCode?: string | null,
  spectateOnly = false,
): UseGameRoomResult {
  const [view, setView] = useState<PlayerGameView | null>(null);
  const [playerId, setPlayerId] = useState<string | null>(null);
  const [rejoinCode, setRejoinCode] = useState<string | null>(null);
  const [waitingGuests, setWaitingGuests] = useState<WaitingGuestInfo[]>([]);
  const [status, setStatus] = useState<ConnectionStatus>('disconnected');
  const [submittingStepId, setSubmittingStepId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [kickedReason, setKickedReason] = useState<string | null>(null);
  const [replacedReason, setReplacedReason] = useState<string | null>(null);
  const [roomClosedReason, setRoomClosedReason] = useState<string | null>(null);
  const [alreadyInRoomCode, setAlreadyInRoomCode] = useState<string | null>(null);
  const [alreadyInRoomMessage, setAlreadyInRoomMessage] = useState<string | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [connectionErrorCode, setConnectionErrorCode] = useState<string | null>(null);
  const [testMeta, setTestMeta] = useState<TestTableMeta | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [reconnectNonce, setReconnectNonce] = useState(0);

  const socketRef = useRef<PartySocket | null>(null);
  const latestViewRef = useRef<PlayerGameView | null>(null);
  const latestPlayerIdRef = useRef<string | null>(null);
  const testMessagesRef = useRef<ServerMessage[]>([]);
  const submittingStepIdRef = useRef<string | null>(null);
  const nameRef = useRef(playerName);
  nameRef.current = playerName;
  const pendingRejoinCodeRef = useRef<string | null>(initialRejoinCode ?? null);

  useEffect(() => {
    pendingRejoinCodeRef.current = initialRejoinCode ?? null;
  }, [initialRejoinCode]);

  const setSubmitting = useCallback((stepId: string | null) => {
    submittingStepIdRef.current = stepId;
    setSubmittingStepId(stepId);
  }, []);

  useEffect(() => {
    if (!roomCode) {
      latestViewRef.current = null;
      setView(null);
      setPlayerId(null);
      setRejoinCode(null);
      setWaitingGuests([]);
      setStatus('disconnected');
      setSubmitting(null);
      setError(null);
      setErrorCode(null);
      setKickedReason(null);
      setReplacedReason(null);
      setRoomClosedReason(null);
      setAlreadyInRoomCode(null);
      setAlreadyInRoomMessage(null);
      setConnectionError(null);
      setConnectionErrorCode(null);
      setTestMeta(null);
      testMessagesRef.current = [];
      latestPlayerIdRef.current = null;
      return;
    }

    const sessionToken = getOrCreateSessionToken();
    setStatus('connecting');
    setError(null);
    setErrorCode(null);
    setSubmitting(null);
    setKickedReason(null);
    setReplacedReason(null);
    setRoomClosedReason(null);
    setAlreadyInRoomCode(null);
    setAlreadyInRoomMessage(null);
    setConnectionError(null);
    setConnectionErrorCode(null);
    setTestMeta(null);
    testMessagesRef.current = [];
    latestPlayerIdRef.current = null;

    const socket = new PartySocket({
      host: window.location.host,
      party: 'game-room',
      room: roomCode.toUpperCase(),
      // Never buffer actions tapped while disconnected/reconnecting and replay them onto a later step
      maxEnqueuedMessages: 0,
      // Exponential backoff: 1s, 2s, 4s, 8s, 16s, capped at 30s
      minReconnectionDelay: 1_000,
      maxReconnectionDelay: 30_000,
      reconnectionDelayGrowFactor: 2,
    });
    socketRef.current = socket;

    const HIDDEN_DISCONNECT_MS = 5 * 60 * 1_000;
    let terminalClosed = false;
    let closedDueToHidden = false;
    let openedOnce = false;
    let probedFailure = false;
    let hiddenTimer: number | null = null;

    const clearHiddenTimer = () => {
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    };

    const closeTerminally = () => {
      terminalClosed = true;
      closedDueToHidden = false;
      clearHiddenTimer();
      socket.close();
    };

    const sendHello = () => {
      const codeToUse = pendingRejoinCodeRef.current;
      const hello: ClientMessage = {
        type: 'HELLO',
        sessionToken,
        ...(nameRef.current.trim() ? { name: nameRef.current.trim() } : {}),
        ...(codeToUse ? { rejoinCode: codeToUse } : {}),
        ...(spectateOnly ? { spectateOnly: true } : {}),
      };
      socket.send(JSON.stringify(hello));
    };

    const requestSyncOrReconnect = () => {
      if (terminalClosed) return;
      const sock = socketRef.current;
      if (!sock) return;
      if (sock.readyState === WebSocket.OPEN) {
        const syncMsg: ClientMessage = { type: 'SYNC' };
        sock.send(JSON.stringify(syncMsg));
      } else if (sock.readyState === WebSocket.CLOSED) {
        sock.reconnect();
      }
    };

    socket.addEventListener('open', () => {
      openedOnce = true;
      setStatus('connected');
      setConnectionError(null);
      setConnectionErrorCode(null);
      setSubmitting(null);
      sendHello();
    });

    const probeConnectFailure = () => {
      if (openedOnce || terminalClosed || probedFailure) return;
      probedFailure = true;
      fetch(`/parties/game-room/${encodeURIComponent(roomCode.toUpperCase())}`, {
        credentials: 'include',
        cache: 'no-store',
      })
        .then(async (res) => {
          if (res.status === 503) {
            let body: { code?: string } = {};
            try {
              body = (await res.json()) as { code?: string };
            } catch {
              // ignore non-json
            }
            closeTerminally();
            if (body.code === 'DAILY_LIMIT') {
              setConnectionErrorCode('DAILY_LIMIT');
              setConnectionError(formatDailyLimitMessage());
            } else {
              setConnectionErrorCode('ROOMS_UNAVAILABLE');
              setConnectionError(ROOMS_UNAVAILABLE_MESSAGE);
            }
          }
        })
        .catch(() => {
          // Network offline — let PartySocket backoff handle it
        });
    };

    socket.addEventListener('error', () => {
      probeConnectFailure();
    });

    socket.addEventListener('close', () => {
      setStatus('disconnected');
      setSubmitting(null);
      probeConnectFailure();
    });

    socket.addEventListener('message', (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as ServerMessage;
        testMessagesRef.current = [...testMessagesRef.current.slice(-49), msg];
        if (msg.type === 'WELCOME') {
          latestPlayerIdRef.current = msg.playerId;
          setPlayerId(msg.playerId);
          setRejoinCode(msg.rejoinCode);
          pendingRejoinCodeRef.current = null;
        } else if (msg.type === 'TEST_META') {
          setTestMeta(msg.meta);
          if (msg.meta.actingAsPlayerId) {
            latestPlayerIdRef.current = msg.meta.actingAsPlayerId;
            setPlayerId(msg.meta.actingAsPlayerId);
          }
        } else if (msg.type === 'STATE') {
          const prevStepId = latestViewRef.current?.stepId ?? null;
          latestViewRef.current = msg.view;
          setView(msg.view);
          if (prevStepId !== msg.view.stepId) {
            setError(null);
            setErrorCode(null);
          }
          if (
            submittingStepIdRef.current !== null &&
            (msg.view.stepId !== submittingStepIdRef.current ||
              isStepAlreadySubmittedInView(msg.view))
          ) {
            setSubmitting(null);
          }
        } else if (msg.type === 'HOST_ROSTER') {
          setWaitingGuests(msg.waitingGuests);
        } else if (msg.type === 'ERROR') {
          setSubmitting(null);
          if (msg.code === 'STALE_STEP') {
            requestSyncOrReconnect();
          } else {
            setError(msg.message);
            setErrorCode(msg.code);
            if (
              msg.code === 'ROOM_NOT_FOUND' ||
              msg.code === 'ROOM_EXPIRED' ||
              msg.code === 'TEST_TABLE_PRIVATE'
            ) {
              closeTerminally();
            }
          }
        } else if (msg.type === 'KICKED') {
          setSubmitting(null);
          setKickedReason(msg.reason);
          closeTerminally();
        } else if (msg.type === 'REPLACED') {
          setSubmitting(null);
          setReplacedReason(msg.reason);
          closeTerminally();
        } else if (msg.type === 'ROOM_CLOSED') {
          setSubmitting(null);
          setRoomClosedReason(msg.reason);
          closeTerminally();
        } else if (msg.type === 'ALREADY_IN_ROOM') {
          setSubmitting(null);
          setAlreadyInRoomCode(msg.activeRoomCode);
          setAlreadyInRoomMessage(msg.message);
          closeTerminally();
        }
      } catch {
        // Ignore malformed payloads
      }
    });

    // Close the socket if the tab stays hidden > 5 minutes, and reopen cleanly when visible again.
    // Never reconnect after a terminal room close (expired, closed, kicked, replaced, not found, already in room).
    const handleVisibilityChange = () => {
      if (terminalClosed) return;
      if (document.visibilityState === 'hidden') {
        clearHiddenTimer();
        hiddenTimer = window.setTimeout(() => {
          hiddenTimer = null;
          if (terminalClosed || document.visibilityState !== 'hidden') return;
          closedDueToHidden = true;
          socket.close(1000, 'Tab hidden');
        }, HIDDEN_DISCONNECT_MS);
      } else if (document.visibilityState === 'visible') {
        clearHiddenTimer();
        if (closedDueToHidden) {
          closedDueToHidden = false;
          socket.reconnect();
        } else {
          requestSyncOrReconnect();
        }
      }
    };
    const handleOnline = () => {
      if (terminalClosed || closedDueToHidden) return;
      requestSyncOrReconnect();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('online', handleOnline);

    return () => {
      clearHiddenTimer();
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('online', handleOnline);
      socket.close();
      socketRef.current = null;
    };
  }, [roomCode, spectateOnly, reconnectNonce, setSubmitting]);

  // Countdown ticker synced to view.deadline
  useEffect(() => {
    if (!view || view.deadline === null || view.paused) {
      setSecondsLeft(null);
      return;
    }
    const deadline = view.deadline;
    const update = () => {
      setSecondsLeft(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
    };
    update();
    const id = window.setInterval(update, 250);
    return () => window.clearInterval(id);
  }, [view?.deadline, view?.paused]);

  const sendAction = useCallback(
    (action: GameAction): boolean => {
      const sock = socketRef.current;
      if (!sock || sock.readyState !== WebSocket.OPEN) {
        return false;
      }

      const actionStepId = 'stepId' in action ? action.stepId : undefined;
      if (actionStepId !== undefined) {
        const latestStepId = latestViewRef.current?.stepId;
        if (latestStepId && actionStepId !== latestStepId) {
          return false;
        }
        if (submittingStepIdRef.current === actionStepId) {
          return false;
        }
        setSubmitting(actionStepId);
      }

      setError(null);
      setErrorCode(null);
      const msg: ClientMessage = { type: 'ACTION', action };
      sock.send(JSON.stringify(msg));
      return true;
    },
    [setSubmitting],
  );

  const claimSeatWithRejoinCode = useCallback((code: string) => {
    const sock = socketRef.current;
    if (!sock || sock.readyState !== WebSocket.OPEN) {
      setError('Not connected to room server.');
      return;
    }
    setError(null);
    setErrorCode(null);
    const msg: ClientMessage = {
      type: 'HELLO',
      sessionToken: getOrCreateSessionToken(),
      rejoinCode: code,
    };
    sock.send(JSON.stringify(msg));
  }, []);

  const reassignSeat = useCallback(
    (targetPlayerId: string, targetConnectionId: string) => {
      const sock = socketRef.current;
      if (!sock || sock.readyState !== WebSocket.OPEN) {
        setError('Not connected to room server.');
        return;
      }
      setError(null);
      setErrorCode(null);
      const msg: ClientMessage = {
        type: 'REASSIGN_SEAT',
        targetPlayerId,
        targetConnectionId,
      };
      sock.send(JSON.stringify(msg));
    },
    [],
  );

  // Expose read-only window.__notnTest ONLY in admin test tables (strictly undefined in normal rooms)
  useEffect(() => {
    const win = window as unknown as {
      __notnTest?: {
        readonly view: PlayerGameView | null;
        readonly playerId: string | null;
        readonly room: string | null;
        readonly testMeta: TestTableMeta | null;
        readonly messages: readonly ServerMessage[];
      };
    };
    if (testMeta?.enabled && roomCode) {
      win.__notnTest = Object.freeze({
        view,
        playerId,
        room: roomCode.toUpperCase(),
        testMeta,
        messages: Object.freeze([...testMessagesRef.current]),
      });
    } else if ('__notnTest' in win) {
      delete win.__notnTest;
    }
    return () => {
      if ('__notnTest' in win) {
        delete win.__notnTest;
      }
    };
  }, [testMeta, view, playerId, roomCode]);

  const sendTestMessage = useCallback(
    (
      msg: Extract<
        ClientMessage,
        {
          type:
            | 'TEST_ADD_BOT'
            | 'TEST_REMOVE_BOT'
            | 'TEST_SET_SEAT'
            | 'TEST_SET_BOT_MODE'
            | 'TEST_STEP_BOTS'
            | 'TEST_RUN_TO_NEXT_ROUND';
        }
      >,
    ) => {
      const sock = socketRef.current;
      if (!sock || sock.readyState !== WebSocket.OPEN) return;
      sock.send(JSON.stringify(msg));
    },
    [],
  );

  const reclaimHere = useCallback(() => {
    setReplacedReason(null);
    setReconnectNonce((n) => n + 1);
  }, []);

  const retryConnection = useCallback(() => {
    setConnectionError(null);
    setConnectionErrorCode(null);
    setReconnectNonce((n) => n + 1);
  }, []);

  const clearError = useCallback(() => {
    setError(null);
    setErrorCode(null);
  }, []);

  const actionPending =
    submittingStepId !== null && submittingStepId === view?.stepId;

  return {
    view,
    playerId,
    rejoinCode,
    waitingGuests,
    status,
    actionPending,
    error,
    errorCode,
    kickedReason,
    replacedReason,
    roomClosedReason,
    alreadyInRoomCode,
    alreadyInRoomMessage,
    connectionError,
    connectionErrorCode,
    testMeta,
    secondsLeft,
    sendAction,
    sendTestMessage,
    claimSeatWithRejoinCode,
    reassignSeat,
    reclaimHere,
    retryConnection,
    clearError,
  };
}
