import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import type {
  ClientMessage,
  GameAction,
  NinjaCard,
  PlayerGameView,
  PlayerKnowledgeEntry,
  PublicLogEntry,
  PublicPlayerView,
  RoundSummary,
  TestTableMeta,
} from '@notn/shared';
import { useMediaQuery } from '../hooks/useMediaQuery.js';
import { useTurnAlerts } from '../hooks/useTurnAlerts.js';
import { useWakeLock } from '../hooks/useWakeLock.js';
import { soundManager } from '../lib/audio.js';
import {
  classifyToastEvent,
  formatCompactLog,
  isDawnRecapLog,
  isKillLog,
  type ToastNotice,
} from '../lib/log-format.js';
import {
  buildSeatNotes,
  type SeatGuess,
  type SeatNotesSummary,
} from '../lib/seat-notes.js';
import {
  CATEGORY_STYLES,
  formatHouse,
  getCardArtBase,
  houseBadgeClass,
  isDawnPhase,
  phaseTitle,
  phaseToCategory,
  shortPhaseTitle,
} from '../lib/theme.js';
import { CardExplainModal } from './CardExplainModal.js';
import { NinjaCardFrame } from './CardFrame.js';
import {
  CenterPrompt,
  DawnRecapBody,
  type KillMomentNotice,
} from './CenterPrompt.js';
import { CountdownRing } from './CountdownRing.js';
import { EventToast } from './EventToast.js';
import { IntelDrawer } from './IntelDrawer.js';
import { CategoryIcon, HouseIcon, ShurikenTokenIcon } from './PhaseIcon.js';
import {
  DesktopRecentEventsColumn,
  MobileRecentEventsStrip,
} from './RecentEventsPanel.js';
import { SeatNotesModal } from './SeatNotesModal.js';
import { SeatTable } from './SeatTable.js';
import { TableBackground } from './TableBackground.js';
import { TestTableBar } from './TestTableBar.js';

interface GameTableProps {
  view: PlayerGameView;
  playerId: string | null;
  secondsLeft: number | null;
  connected?: boolean;
  actionPending?: boolean;
  error: string | null;
  muted: boolean;
  testMeta?: TestTableMeta | null;
  isPreviewFrame?: boolean;
  onSendTestMessage?: (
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
  onToggleMute: () => void;
  onAction: (action: GameAction) => boolean | void;
  onOpenGuidebook: () => void;
  onOpenSeatMenu: () => void;
  onOpenSettings: () => void;
  onReturnHome: () => void;
  initialExplainCard?: NinjaCard | null;
  initialPeekResult?: PlayerKnowledgeEntry | null;
  initialKillMoment?: KillMomentNotice | null;
}

function getStepDurationSeconds(view: PlayerGameView): number {
  const s = view.settings;
  if (view.phase === 'HOUSE_VIEW') return Math.round(s.houseViewMs / 1000);
  if (view.phase === 'DRAFT_PICK_1' || view.phase === 'DRAFT_PICK_2') {
    return Math.round(s.draftPickMs / 1000);
  }
  if (view.phase === 'HOUSE_REVEAL') return Math.round(s.revealBeatMs / 1000);
  if (view.phase === 'SCORING') return Math.round(s.scoringBeatMs / 1000);
  if (view.nightStep === 'ANNOUNCE' || view.nightStep === 'PHASE_END') {
    return Math.round(s.phaseBeatMs / 1000);
  }
  if (view.nightStep === 'DECLARE') return Math.round(s.declareMs / 1000);
  if (view.nightStep === 'REACT') return Math.round(s.reactionMs / 1000);
  return Math.round(s.resolveActionMs / 1000);
}

function isPlayerActionNeeded(view: PlayerGameView): boolean {
  const pr = view.prompt;
  if (!pr) return false;
  if (pr.kind === 'HOUSE_VIEW') return !pr.ready;
  if (pr.kind === 'DRAFT_PICK') return !pr.alreadyPicked;
  if (pr.kind === 'DECLARE_PHASE') return pr.canAct && !pr.alreadyDeclared;
  if (
    pr.kind === 'PICK_TARGET' ||
    pr.kind === 'PICK_TWO_TARGETS' ||
    pr.kind === 'DECIDE_SWAP' ||
    pr.kind === 'GRAVE_DIGGER_PICK' ||
    pr.kind === 'DECIDE_REVEAL' ||
    pr.kind === 'SPIRIT_MERCHANT_PEEK' ||
    pr.kind === 'SPIRIT_MERCHANT_SWAP' ||
    pr.kind === 'THIEF_STEAL' ||
    pr.kind === 'SHINOBI_DECIDE_KILL' ||
    pr.kind === 'REACT_TO_KILL'
  ) {
    return true;
  }
  return false;
}

function buildStatusLineText(view: PlayerGameView, compact: boolean): string {
  const nameOf = (id: string) =>
    view.players.find((p) => p.id === id)?.name ?? id;
  const pr = view.prompt;

  // Never show waiting player names during Night (no-tell timing; engine already omits them)
  if (
    (view.phase === 'HOUSE_VIEW' ||
      view.phase === 'DRAFT_PICK_1' ||
      view.phase === 'DRAFT_PICK_2') &&
    view.submissionProgress?.waitingOnPlayerIds &&
    view.submissionProgress.waitingOnPlayerIds.length > 0
  ) {
    const names = view.submissionProgress.waitingOnPlayerIds.map(nameOf).join(', ');
    return `Waiting on: ${names}`;
  }

  if (pr) {
    if (pr.kind === 'WAITING_FOR_ACTION') {
      const actor = nameOf(pr.actorId);
      const targets = pr.targetIds.map(nameOf);
      if (compact) {
        return targets.length > 0
          ? `${actor} on ${targets.join(' & ')}`
          : `${actor} is choosing`;
      }
      const phaseLabel = shortPhaseTitle(view.phase);
      return targets.length > 0
        ? `${phaseLabel}: ${actor} on ${targets.join(' & ')}`
        : `${phaseLabel}: ${actor} is choosing`;
    }
    if (pr.kind === 'WAITING_FOR_REACTION') {
      return `Waiting on ${nameOf(pr.targetId)}`;
    }
    if (pr.kind === 'REACT_TO_KILL') {
      return 'Your turn';
    }
    if (pr.kind === 'DECLARE_PHASE') {
      return pr.alreadyDeclared ? 'Waiting for others' : 'Your turn';
    }
    if (pr.kind === 'PHASE_BEAT') {
      return pr.beat === 'ANNOUNCE'
        ? `${shortPhaseTitle(view.phase)} begins`
        : `${shortPhaseTitle(view.phase)} complete`;
    }
    if (
      pr.kind === 'PICK_TARGET' ||
      pr.kind === 'PICK_TWO_TARGETS' ||
      pr.kind === 'DECIDE_SWAP' ||
      pr.kind === 'GRAVE_DIGGER_PICK' ||
      pr.kind === 'DECIDE_REVEAL' ||
      pr.kind === 'SPIRIT_MERCHANT_PEEK' ||
      pr.kind === 'SPIRIT_MERCHANT_SWAP' ||
      pr.kind === 'THIEF_STEAL' ||
      pr.kind === 'SHINOBI_DECIDE_KILL'
    ) {
      return 'Your turn';
    }
  }

  if (view.phase === 'HOUSE_REVEAL') return 'Dawn: Houses revealed';
  if (view.phase === 'SCORING') return 'Dawn: Honor awarded';
  if (view.phase === 'GAME_OVER') return 'Match complete';
  return shortPhaseTitle(view.phase);
}

function IntelEyeIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M2 10s3.2-5 8-5 8 5 8 5-3.2 5-8 5-8-5-8-5Z" />
      <circle cx="10" cy="10" r="2.2" />
    </svg>
  );
}

function getShownMomentsStorageKey(roomCode: string, playerId: string | null): string {
  return `notn:shown-moments:${roomCode}:${playerId ?? 'spectator'}`;
}

function loadShownMomentIds(roomCode: string, playerId: string | null): Set<string> {
  if (typeof window === 'undefined' || roomCode === 'NINJ') return new Set();
  try {
    const raw = window.sessionStorage.getItem(getShownMomentsStorageKey(roomCode, playerId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr) ? new Set(arr.filter((x): x is string => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function persistShownMomentIds(
  roomCode: string,
  playerId: string | null,
  ids: Set<string>,
): void {
  if (typeof window === 'undefined' || roomCode === 'NINJ') return;
  try {
    window.sessionStorage.setItem(
      getShownMomentsStorageKey(roomCode, playerId),
      JSON.stringify(Array.from(ids).slice(-250)),
    );
  } catch {
    // ignore storage errors
  }
}

function isCompletedPeek(entry: PlayerKnowledgeEntry): boolean {
  if (entry.kind === 'SPY_PEEK' || entry.kind === 'MYSTIC_PEEK') return true;
  if (entry.kind === 'SPIRIT_MERCHANT_HOUSE' || entry.kind === 'SPIRIT_MERCHANT_TOKEN') {
    return true;
  }
  if (entry.kind === 'GRAVE_DIGGER_PICK') return true;
  if (entry.kind === 'SHAPESHIFTER_RESULT') return entry.swapped !== null;
  if (entry.kind === 'TROUBLEMAKER_PEEK') return entry.revealed !== null;
  if (entry.kind === 'SHINOBI_PEEK') return entry.killed !== null;
  return false;
}

export function GameTable({
  view,
  playerId,
  secondsLeft,
  connected = true,
  actionPending = false,
  error,
  muted,
  testMeta = null,
  isPreviewFrame = false,
  onSendTestMessage,
  onToggleMute,
  onAction,
  onOpenGuidebook,
  onOpenSeatMenu,
  onOpenSettings,
  onReturnHome,
  initialExplainCard = null,
  initialPeekResult = null,
  initialKillMoment = null,
}: GameTableProps) {
  const isPhone = useMediaQuery('(max-width: 767px)');
  const isTablet = useMediaQuery('(min-width: 768px) and (max-width: 1023px)');
  const isSmallLaptop = useMediaQuery('(min-width: 1024px) and (max-width: 1279px)');
  const isLaptop = useMediaQuery('(min-width: 1024px)');
  const isTabletLandscape = useMediaQuery(
    '(min-width: 768px) and (max-width: 1023px) and (orientation: landscape)',
  );
  const isTabletPortrait = useMediaQuery(
    '(min-width: 768px) and (max-width: 1023px) and (orientation: portrait)',
  );
  const showSidePanel = isLaptop || isTabletLandscape;

  const [intelOpen, setIntelOpen] = useState(false);
  const [intelInitialTab, setIntelInitialTab] = useState<'events' | 'intel'>('events');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [explainCard, setExplainCard] = useState<NinjaCard | null>(initialExplainCard);
  const [selectedTargets, setSelectedTargets] = useState<string[]>([]);
  const [ownHouseHidden, setOwnHouseHidden] = useState(false);
  // Private client-only per-seat guesses & free-text notes (never transmitted to server; cleared every round)
  const [seatGuesses, setSeatGuesses] = useState<Record<string, SeatGuess>>({});
  const [seatNoteTexts, setSeatNoteTexts] = useState<Record<string, string>>({});
  const [activeNotesPlayerId, setActiveNotesPlayerId] = useState<string | null>(null);
  // Controlled admin bar visibility so "Show admin bar" sits cleanly in the top header row with zero UI overlap
  const [adminBarHidden, setAdminBarHidden] = useState<boolean>(isPreviewFrame);
  // Queued 4-second kill/honor toasts
  const [toastQueue, setToastQueue] = useState<ToastNotice[]>([]);

  // ONUW-style Peek Result card & 2-second crimson Kill Moment card
  const [activePeekResult, setActivePeekResult] =
    useState<PlayerKnowledgeEntry | null>(initialPeekResult);
  const [activeKillMoment, setActiveKillMoment] =
    useState<KillMomentNotice | null>(initialKillMoment);

  // "Last night" recap card state (filtered to kills, saves, honor, revealed Houses & private intel only!)
  const [recapDismissedRound, setRecapDismissedRound] = useState<number | null>(null);
  const [recapModalOpen, setRecapModalOpen] = useState(false);
  const [savedRoundSnapshot, setSavedRoundSnapshot] = useState<{
    round: number;
    summary: RoundSummary | null;
    players: PublicPlayerView[];
  } | null>(null);

  useEffect(() => {
    if (
      (view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING') &&
      view.lastRoundSummary
    ) {
      setSavedRoundSnapshot({
        round: view.roundNumber,
        summary: view.lastRoundSummary,
        players: view.players,
      });
    }
  }, [view.phase, view.roundNumber, view.lastRoundSummary, view.players]);

  const lastCompletedNight = useMemo<{ round: number; events: PublicLogEntry[] }>(() => {
    const isDawnNow =
      view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING' || view.phase === 'GAME_OVER';
    const targetRound = isDawnNow ? view.roundNumber : view.roundNumber - 1;
    if (targetRound <= 0) return { round: 0, events: [] };
    const events = view.log.filter(
      (e) =>
        e.round === targetRound &&
        (e.phase.startsWith('NIGHT_') || e.phase === 'HOUSE_REVEAL' || e.phase === 'SCORING') &&
        isDawnRecapLog(e),
    );
    return { round: targetRound, events };
  }, [view.log, view.phase, view.roundNumber]);

  const isDawnRecapPhase = view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING';
  const showCenterNightRecap =
    isDawnRecapPhase &&
    (lastCompletedNight.events.length > 0 || view.lastRoundSummary !== null) &&
    recapDismissedRound !== lastCompletedNight.round;

  const canReopenNightRecap =
    (lastCompletedNight.events.length > 0 ||
      savedRoundSnapshot?.round === lastCompletedNight.round) &&
    lastCompletedNight.round > 0 &&
    view.phase !== 'GAME_OVER' &&
    (!isDawnRecapPhase || recapDismissedRound === lastCompletedNight.round);

  // Clear private seat guesses & notes automatically whenever a new round starts
  const prevRoundRef = useRef(view.roundNumber);
  useEffect(() => {
    if (view.roundNumber !== prevRoundRef.current) {
      prevRoundRef.current = view.roundNumber;
      setSeatGuesses({});
      setSeatNoteTexts({});
    }
  }, [view.roundNumber]);

  // Persistent per-client shown moment registry (prevents duplicate mounts across phase changes, reconnects, or re-renders)
  const shownMomentKey = `${view.roomCode}:${playerId ?? 'spectator'}`;
  const shownMomentsKeyRef = useRef<string>(shownMomentKey);
  const shownMomentsRef = useRef<Set<string>>(
    loadShownMomentIds(view.roomCode, playerId),
  );
  if (shownMomentsKeyRef.current !== shownMomentKey) {
    shownMomentsKeyRef.current = shownMomentKey;
    shownMomentsRef.current = loadShownMomentIds(view.roomCode, playerId);
  }

  // Detect newly resolved private peeks to pop the ONUW-style Peek Result card ONCE per knowledge id
  const seenKnowledgeIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    const list = view.self?.knowledge ?? [];
    if (seenKnowledgeIdsRef.current === null) {
      seenKnowledgeIdsRef.current = new Set(list.filter(isCompletedPeek).map((k) => k.id));
      return;
    }
    let newest: PlayerKnowledgeEntry | null = null;
    for (const k of list) {
      if (!isCompletedPeek(k)) continue;
      const momentId = `peek:${k.id}`;
      if (
        !seenKnowledgeIdsRef.current.has(k.id) &&
        !shownMomentsRef.current.has(momentId)
      ) {
        seenKnowledgeIdsRef.current.add(k.id);
        shownMomentsRef.current.add(momentId);
        persistShownMomentIds(view.roomCode, playerId, shownMomentsRef.current);
        newest = k;
      }
    }
    if (newest) {
      setActivePeekResult(newest);
    }
  }, [view.self?.knowledge, view.roomCode, playerId]);

  // Clear peek/kill moments automatically when the player's own turn arrives or Dawn/Game Over begins
  const myTurn = isPlayerActionNeeded(view);
  const isDawnOrOver =
    view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING' || view.phase === 'GAME_OVER';
  useEffect(() => {
    if (myTurn || isDawnOrOver) {
      setActivePeekResult(null);
      setActiveKillMoment(null);
    }
  }, [myTurn, isDawnOrOver, view.stepId]);

  // Queue Honor toasts, and show the 2-second crimson Kill Moment card ONCE per log event id
  const seenLogIdsRef = useRef<Set<string> | null>(null);
  useEffect(() => {
    if (seenLogIdsRef.current === null) {
      seenLogIdsRef.current = new Set(view.log.map((e) => e.id));
      return;
    }
    const incoming: ToastNotice[] = [];
    let latestKill: KillMomentNotice | null = null;
    for (const entry of view.log) {
      if (!seenLogIdsRef.current.has(entry.id)) {
        seenLogIdsRef.current.add(entry.id);
        const notice = classifyToastEvent(entry);
        if (notice) incoming.push(notice);
        const killMomentId = `kill:${entry.id}`;
        if (isKillLog(entry) && !shownMomentsRef.current.has(killMomentId)) {
          shownMomentsRef.current.add(killMomentId);
          persistShownMomentIds(view.roomCode, playerId, shownMomentsRef.current);
          latestKill = { id: entry.id, text: formatCompactLog(entry) };
        }
      }
    }
    if (incoming.length > 0) {
      setToastQueue((prev) => [...prev, ...incoming]);
    }
    if (latestKill) {
      setActiveKillMoment(latestKill);
    }
  }, [view.log, view.roomCode, playerId]);

  // Auto-dismiss Kill Moment card after 2 seconds (unless opened via demo fixture)
  useEffect(() => {
    if (!activeKillMoment || initialKillMoment?.id === activeKillMoment.id) return undefined;
    const tid = window.setTimeout(() => {
      setActiveKillMoment((cur) => (cur?.id === activeKillMoment.id ? null : cur));
    }, 2_000);
    return () => window.clearTimeout(tid);
  }, [activeKillMoment, initialKillMoment]);

  const activeToast = toastQueue[0] ?? null;
  useEffect(() => {
    if (!activeToast) return undefined;
    const tid = window.setTimeout(() => {
      setToastQueue((prev) => prev.slice(1));
    }, 4_000);
    return () => window.clearTimeout(tid);
  }, [activeToast?.id]);

  const notesByPlayerId = useMemo<Record<string, SeatNotesSummary>>(() => {
    const out: Record<string, SeatNotesSummary> = {};
    for (const p of view.players) {
      out[p.id] = buildSeatNotes(p, view, seatGuesses[p.id] ?? null);
    }
    return out;
  }, [view, seatGuesses]);

  const handleSetGuess = (targetPlayerId: string, guess: SeatGuess | null) => {
    setSeatGuesses((prev) => {
      const next = { ...prev };
      if (guess === null) {
        delete next[targetPlayerId];
      } else {
        next[targetPlayerId] = guess;
      }
      return next;
    });
  };

  const handleSetNoteText = (targetPlayerId: string, text: string) => {
    setSeatNoteTexts((prev) => {
      const next = { ...prev };
      if (!text.trim()) {
        delete next[targetPlayerId];
      } else {
        next[targetPlayerId] = text;
      }
      return next;
    });
  };

  // Audio reactive cues (fixed cues on state transitions; zero timing leaks)
  const prevPhaseRef = useRef(view.phase);
  const prevStepRef = useRef(view.nightStep);
  const prevAliveCountRef = useRef(view.players.filter((p) => p.alive).length);
  const prevTotalTokensRef = useRef(
    view.players.reduce((sum, p) => sum + p.tokenCount, 0),
  );

  useEffect(() => {
    setSelectedTargets([]);
  }, [view.stepId]);

  useEffect(() => {
    if (view.phase !== prevPhaseRef.current) {
      if (view.phase.startsWith('NIGHT_')) {
        soundManager.play('phase-drum');
      } else if (view.phase === 'DRAFT_PICK_1' || view.phase === 'DRAFT_PICK_2') {
        soundManager.play('card-deal');
      } else if (view.phase === 'HOUSE_VIEW') {
        soundManager.play('house-flip');
      } else if (view.phase === 'HOUSE_REVEAL') {
        soundManager.play('reveal-gong');
      } else if (view.phase === 'GAME_OVER') {
        soundManager.play('victory');
      }
      prevPhaseRef.current = view.phase;
    }

    if (view.nightStep !== prevStepRef.current) {
      if (view.nightStep === 'REACT') {
        soundManager.play('react-bell');
      }
      prevStepRef.current = view.nightStep;
    }

    const aliveNow = view.players.filter((p) => p.alive).length;
    if (aliveNow < prevAliveCountRef.current) {
      soundManager.play('kill-slash');
      window.setTimeout(() => soundManager.play('standee-fall'), 140);
    }
    prevAliveCountRef.current = aliveNow;

    const tokensNow = view.players.reduce((sum, p) => sum + p.tokenCount, 0);
    if (tokensNow > prevTotalTokensRef.current) {
      soundManager.play('honor-chime');
    }
    prevTotalTokensRef.current = tokensNow;
  }, [view.phase, view.nightStep, view.players]);

  const isHost = playerId !== null && view.hostId === playerId;
  const self = view.self;
  const prompt = view.prompt;

  // Focus layout rules:
  // - Phone (<768px): focus during your turn, Dawn, Game Over, or peek/kill moment.
  //   During PHASE_BEAT, hold the previous phone focus mode so the layout NEVER flickers!
  // - Tablet (768-1023px): focus during your turn, Dawn, Game Over, or peek moment (hides ring so cards never scroll!).
  // - Small laptop (1024-1279px): focus during your turn EXCEPT target picking (where ring stays visible for clicking seats!).
  // - Wide laptop (>=1280px): ring stays visible.
  const isTargetPickPrompt =
    prompt?.kind === 'PICK_TARGET' ||
    prompt?.kind === 'PICK_TWO_TARGETS' ||
    prompt?.kind === 'SPIRIT_MERCHANT_PEEK' ||
    prompt?.kind === 'THIEF_STEAL';
  const isDawnOrGameOver =
    view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING' || view.phase === 'GAME_OVER';
  const isPhaseBeat = prompt?.kind === 'PHASE_BEAT';

  const lastPhoneFocusRef = useRef<boolean>(false);
  let phoneFocusMode: boolean;
  if (!isPhone) {
    phoneFocusMode = false;
  } else if (isDawnOrGameOver) {
    phoneFocusMode = true;
    lastPhoneFocusRef.current = true;
  } else if (isPhaseBeat) {
    phoneFocusMode = lastPhoneFocusRef.current;
  } else {
    phoneFocusMode =
      myTurn ||
      activePeekResult !== null ||
      activeKillMoment !== null;
    lastPhoneFocusRef.current = phoneFocusMode;
  }

  const tableFocusMode = isPhone
    ? phoneFocusMode
    : isTablet
      ? myTurn || isDawnOrGameOver || activePeekResult !== null
      : isSmallLaptop
        ? (myTurn && !isTargetPickPrompt) || isDawnOrGameOver || activePeekResult !== null
        : false;

  // Your-turn alerts & Screen Wake Lock
  useTurnAlerts(myTurn && view.phase !== 'GAME_OVER', view.stepId);
  useWakeLock(view.phase !== 'GAME_OVER');
  const activeCat = phaseToCategory(view.phase);
  const phaseStyle = activeCat ? CATEGORY_STYLES[activeCat] : null;
  const totalSeconds = getStepDurationSeconds(view);
  const statusLineText = useMemo(
    () => buildStatusLineText(view, isPhone),
    [view, isPhone],
  );

  let activeActorId: string | null = null;
  let highlightedTargetIds: string[] = [];
  let selectableTargetIds: string[] = [];

  if (prompt) {
    if (prompt.kind === 'WAITING_FOR_ACTION') {
      activeActorId = prompt.actorId;
      highlightedTargetIds = prompt.targetIds;
    } else if (prompt.kind === 'WAITING_FOR_REACTION') {
      activeActorId = prompt.attackerId;
      highlightedTargetIds = [prompt.targetId];
    } else if (prompt.kind === 'REACT_TO_KILL') {
      activeActorId = prompt.attackerId;
      if (playerId) highlightedTargetIds = [playerId];
    } else if (
      prompt.kind === 'PICK_TARGET' ||
      prompt.kind === 'PICK_TWO_TARGETS' ||
      prompt.kind === 'SPIRIT_MERCHANT_PEEK' ||
      prompt.kind === 'THIEF_STEAL'
    ) {
      activeActorId = playerId;
      selectableTargetIds = prompt.validTargetIds;
    }
  }

  const handleSeatClick = (targetId: string) => {
    if (!playerId || !prompt || actionPending || !connected) return;
    if (prompt.kind === 'PICK_TARGET' && prompt.validTargetIds.includes(targetId)) {
      setSelectedTargets((prev) => {
        if (prev[0] === targetId) {
          // Second click on same seat confirms!
          soundManager.play('card-play');
          onAction({
            type: 'SELECT_TARGET',
            playerId,
            targetId,
            stepId: view.stepId,
          });
          return prev;
        }
        return [targetId];
      });
    } else if (
      prompt.kind === 'PICK_TWO_TARGETS' &&
      prompt.validTargetIds.includes(targetId)
    ) {
      setSelectedTargets((prev) => {
        if (prev.includes(targetId)) return prev.filter((id) => id !== targetId);
        if (prev.length >= 2) return [prev[1]!, targetId];
        return [...prev, targetId];
      });
    } else if (
      (prompt.kind === 'SPIRIT_MERCHANT_PEEK' || prompt.kind === 'THIEF_STEAL') &&
      prompt.validTargetIds.includes(targetId)
    ) {
      setSelectedTargets([targetId]);
    }
  };

  const handleReopenLastNight = () => {
    if (isDawnRecapPhase) {
      setRecapDismissedRound(null);
    } else {
      setRecapModalOpen(true);
    }
  };

  const openDrawer = (tab: 'events' | 'intel') => {
    setIntelInitialTab(tab);
    setIntelOpen(true);
  };

  return (
    <div
      data-testid="game-screen"
      data-phone-focus={phoneFocusMode ? 'true' : 'false'}
      data-table-focus={tableFocusMode ? 'true' : 'false'}
      className="safe-shell relative flex h-[100dvh] flex-col overflow-hidden"
    >
      <TableBackground mood={isDawnPhase(view.phase) ? 'dawn' : 'night'} />

      {/* Admin Test Table Seat Switcher & Bot Controls (test tables ONLY) */}
      {testMeta?.enabled && onSendTestMessage && (
        <TestTableBar
          roomCode={view.roomCode}
          testMeta={testMeta}
          isPreviewFrame={isPreviewFrame}
          barHidden={adminBarHidden}
          onSetBarHidden={setAdminBarHidden}
          onSendTestMessage={onSendTestMessage}
        />
      )}

      {/* Top HUD Bar — single row on phones; fixed 48px height on md+ so header never shifts table height by even 1px */}
      <header
        data-testid="game-header"
        className={`safe-top relative z-30 flex shrink-0 flex-nowrap items-center justify-between gap-1.5 border-b px-2.5 py-1.5 shadow-md backdrop-blur-md transition-colors md:h-[48px] md:px-3 md:py-0 ${
          myTurn
            ? 'border-gold-seal/70 bg-night-indigo/92'
            : 'border-night-rim/50 bg-night-indigo/86'
        }`}
      >
        <div className="flex min-w-0 items-center gap-1.5 md:gap-2">
          <span className="shrink-0 rounded border border-gold-seal/45 bg-night-slate/90 px-1.5 py-0.5 font-mono text-[0.7rem] font-extrabold tracking-widest text-gold-bright md:px-2 md:text-xs">
            {view.roomCode}
          </span>
          <span
            data-testid="header-phase-pill"
            className={`inline-flex min-w-0 items-center gap-1 rounded-lg border px-2 py-0.5 text-[0.7rem] font-bold md:gap-1.5 md:text-xs ${
              phaseStyle
                ? phaseStyle.badge
                : 'border-night-rim/70 bg-night-slate/90 text-moon-cream'
            }`}
          >
            {activeCat && <CategoryIcon category={activeCat} className="h-3.5 w-3.5 shrink-0" />}
            <span className="truncate md:hidden">
              {shortPhaseTitle(view.phase)}
            </span>
            <span className="hidden truncate md:inline">
              R{view.roundNumber} · {phaseTitle(view.phase)}
            </span>
          </span>

          {testMeta?.enabled && adminBarHidden && (
            <button
              type="button"
              data-testid="show-admin-bar-btn"
              onClick={() => setAdminBarHidden(false)}
              className="btn-tab btn-tab-gold shrink-0 px-2 py-0.5 text-[0.65rem]"
            >
              <span className="md:hidden">Admin</span>
              <span className="hidden md:inline">Show admin bar</span>
            </button>
          )}

          {canReopenNightRecap && (
            <button
              type="button"
              data-testid="reopen-last-night-btn"
              onClick={handleReopenLastNight}
              className="btn-tab btn-tab-gold hidden shrink-0 px-2 py-0.5 text-[0.68rem] md:inline-flex"
            >
              Last night
            </button>
          )}

          {view.paused && (
            <span className="shrink-0 rounded bg-seal-crimson/40 px-1.5 py-0.5 text-[0.62rem] font-bold uppercase text-moon-cream ring-1 ring-seal-crimson/70">
              Paused
            </span>
          )}
        </div>

        <div className="relative flex shrink-0 items-center gap-1.5 text-xs">
          {(secondsLeft !== null || view.paused) && view.phase !== 'GAME_OVER' ? (
            <CountdownRing
              secondsLeft={secondsLeft ?? 0}
              totalSeconds={totalSeconds}
              paused={view.paused}
            />
          ) : (
            !view.settings.timersEnabled &&
            view.phase !== 'GAME_OVER' && (
              <span className="rounded-full border border-night-rim/60 bg-night-deep/75 px-2 py-0.5 text-[0.65rem] font-semibold text-moon-dim">
                No Timer
              </span>
            )
          )}

          {/* Phone compact controls: Intel icon + count badge, and "⋯" overflow menu */}
          <div className="flex items-center gap-1.5 md:hidden">
            <button
              type="button"
              data-testid="mobile-intel-btn"
              aria-label={`Private Intel (${self?.knowledge.length ?? 0})`}
              onClick={() => openDrawer('intel')}
              className="btn-tab btn-tab-gold relative flex h-8 min-w-[38px] items-center justify-center gap-1 px-2 text-xs"
            >
              <IntelEyeIcon className="h-3.5 w-3.5" />
              <span className="font-mono text-[0.68rem] font-extrabold">
                {self?.knowledge.length ?? 0}
              </span>
            </button>

            <button
              type="button"
              data-testid="mobile-header-menu-btn"
              aria-label="More options"
              aria-expanded={mobileMenuOpen}
              onClick={() => setMobileMenuOpen((o) => !o)}
              className="btn-tab flex h-8 w-8 items-center justify-center text-base font-bold"
            >
              ⋯
            </button>
          </div>

          {/* Desktop/Tablet full header buttons */}
          <div className="hidden items-center gap-1.5 md:flex">
            {isHost &&
              view.phase !== 'GAME_OVER' &&
              (view.deadline !== null || view.paused) && (
                <button
                  type="button"
                  onClick={() =>
                    onAction({ type: 'TOGGLE_PAUSE', playerId: playerId! })
                  }
                  className="btn-tab px-2.5 py-1 text-[0.7rem]"
                >
                  {view.paused ? 'Resume' : 'Pause'}
                </button>
              )}

            <button
              type="button"
              onClick={() => openDrawer('intel')}
              className="btn-tab btn-tab-gold px-2.5 py-1 text-[0.7rem]"
            >
              Intel ({self?.knowledge.length ?? 0})
            </button>

            <button
              type="button"
              onClick={onOpenSeatMenu}
              className="btn-tab px-2.5 py-1 text-[0.7rem]"
            >
              Seat
            </button>

            <button
              type="button"
              onClick={onOpenGuidebook}
              className="btn-tab px-2.5 py-1 text-[0.7rem]"
            >
              Guide
            </button>

            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-tab px-2.5 py-1 text-[0.7rem]"
            >
              Settings
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute sound' : 'Mute sound'}
              className="btn-tab px-2.5 py-1 text-[0.7rem]"
            >
              {muted ? 'Muted' : 'SFX'}
            </button>
          </div>

          {/* Phone "⋯" dropdown popover */}
          {mobileMenuOpen && (
            <>
              <div
                className="fixed inset-0 z-40 md:hidden"
                onClick={() => setMobileMenuOpen(false)}
              />
              <div
                data-testid="mobile-header-menu"
                className="paper-panel absolute top-full right-0 z-50 mt-1.5 flex w-44 flex-col gap-1 rounded-xl border border-gold-seal/55 p-2 shadow-2xl md:hidden"
              >
                {testMeta?.enabled && adminBarHidden && (
            <button
              type="button"
              data-testid="show-admin-bar-btn"
              onClick={() => setAdminBarHidden(false)}
              className="btn-tab btn-tab-gold shrink-0 px-2 py-0.5 text-[0.65rem]"
            >
              <span className="md:hidden">Admin</span>
              <span className="hidden md:inline">Show admin bar</span>
            </button>
          )}

          {canReopenNightRecap && (
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      handleReopenLastNight();
                    }}
                    className="btn-tab btn-tab-gold min-h-[40px] justify-start px-3 py-1.5 text-xs"
                  >
                    Last night recap
                  </button>
                )}
                {isHost &&
                  view.phase !== 'GAME_OVER' &&
                  (view.deadline !== null || view.paused) && (
                    <button
                      type="button"
                      onClick={() => {
                        setMobileMenuOpen(false);
                        onAction({ type: 'TOGGLE_PAUSE', playerId: playerId! });
                      }}
                      className="btn-tab min-h-[40px] justify-start px-3 py-1.5 text-xs"
                    >
                      {view.paused ? 'Resume Timer' : 'Pause Timer'}
                    </button>
                  )}
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSeatMenu();
                  }}
                  className="btn-tab min-h-[40px] justify-start px-3 py-1.5 text-xs"
                >
                  Seat &amp; Rejoin
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenGuidebook();
                  }}
                  className="btn-tab min-h-[40px] justify-start px-3 py-1.5 text-xs"
                >
                  Guidebook
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onOpenSettings();
                  }}
                  className="btn-tab min-h-[40px] justify-start px-3 py-1.5 text-xs"
                >
                  Settings
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    onToggleMute();
                  }}
                  className="btn-tab min-h-[40px] justify-start px-3 py-1.5 text-xs"
                >
                  Sound: {muted ? 'Muted' : 'On (SFX)'}
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Identical one-row Status Line (fixed 30px height so table never shifts by even 1px between phases) */}
      <div
        data-testid="status-line"
        className="relative z-20 flex h-[30px] shrink-0 items-center justify-between gap-1.5 border-b border-night-rim/40 bg-night-deep/80 px-2.5 text-[0.7rem] text-moon-muted backdrop-blur-sm md:px-3"
      >
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          {view.submissionProgress && !isPhone && (
            <span
              data-testid="submission-progress"
              className="shrink-0 rounded border border-night-rim/65 bg-night-indigo/90 px-1.5 py-0.5 text-[0.65rem] font-bold text-gold-bright"
            >
              Locked: {view.submissionProgress.submitted}/{view.submissionProgress.total}
            </span>
          )}
          <span className="truncate font-medium text-moon-cream/90">
            {statusLineText}
          </span>
        </div>

        {/* Phone always-present House + Honor chips (so hand tray never duplicates them!) */}
        {isPhone && self && (
          <div
            data-testid="focus-status-chips"
            className="flex shrink-0 items-center gap-1"
          >
            <button
              type="button"
              onClick={() => {
                soundManager.play('house-flip');
                setOwnHouseHidden((h) => !h);
              }}
              className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[0.62rem] font-bold ${
                self.houseInspectionLocked && !self.seenHouseCard
                  ? 'border-seal-crimson/70 bg-seal-crimson/30 text-moon-cream'
                  : ownHouseHidden || !self.seenHouseCard
                    ? 'border-night-rim bg-night-slate text-moon-muted'
                    : houseBadgeClass(self.seenHouseCard)
              }`}
            >
              {self.seenHouseCard && !ownHouseHidden && !self.houseInspectionLocked && (
                <HouseIcon house={self.seenHouseCard.house} className="h-2.5 w-2.5" />
              )}
              <span>
                {self.houseInspectionLocked && !self.seenHouseCard
                  ? 'Covered'
                  : ownHouseHidden
                    ? 'Hidden'
                    : self.seenHouseCard
                      ? formatHouse(self.seenHouseCard)
                      : '—'}
              </span>
            </button>
            <span className="inline-flex items-center gap-0.5 rounded border border-gold-seal/50 bg-night-indigo/90 px-1.5 py-0.5 text-[0.62rem] font-bold text-gold-bright">
              <ShurikenTokenIcon className="h-2.5 w-2.5" />
              {self.totalHonor} pts
            </span>
          </div>
        )}
      </div>

      {!connected && (
        <div
          role="status"
          className="relative z-30 border-b border-gold-seal/55 bg-night-indigo/95 px-3 py-1 text-center text-xs font-medium text-gold-bright"
        >
          Reconnecting to room…
        </div>
      )}

      {error && (
        <div className="relative z-30 border-b border-seal-crimson/60 bg-seal-crimson/85 px-3 py-1.5 text-center text-xs font-medium text-moon-cream">
          {error}
        </div>
      )}

      <EventToast toast={activeToast} />

      {/* Main Responsive Table + Side Panel */}
      <div className="relative z-10 flex min-h-0 flex-1 overflow-hidden">
        <SeatTable
          players={view.players}
          selfId={playerId}
          hostId={view.hostId}
          phase={view.phase}
          waitingOnPlayerIds={view.submissionProgress?.waitingOnPlayerIds}
          focusMode={tableFocusMode}
          activeActorId={activeActorId}
          highlightedTargetIds={highlightedTargetIds}
          selectableTargetIds={selectableTargetIds}
          selectedTargetIds={selectedTargets}
          notesByPlayerId={notesByPlayerId}
          onSelectSeat={handleSeatClick}
          onOpenSeatNotes={(pid) => setActiveNotesPlayerId(pid)}
          centerContent={
            <CenterPrompt
              view={view}
              playerId={playerId}
              secondsLeft={secondsLeft}
              isMyTurn={myTurn}
              connected={connected}
              actionPending={actionPending}
              selectedTargets={selectedTargets}
              showNightRecap={showCenterNightRecap}
              nightRecapEvents={lastCompletedNight.events}
              onDismissNightRecap={() =>
                setRecapDismissedRound(lastCompletedNight.round)
              }
              activePeekResult={activePeekResult}
              onDismissPeekResult={() => setActivePeekResult(null)}
              activeKillMoment={activeKillMoment}
              onDismissKillMoment={() => setActiveKillMoment(null)}
              onToggleTarget={handleSeatClick}
              onAction={onAction}
              onExplainCard={setExplainCard}
              onReturnHome={onReturnHome}
            />
          }
        />

        {showSidePanel && (
          <DesktopRecentEventsColumn
            log={view.log}
            compactTablet={isTabletLandscape}
            onOpenFullLog={() => openDrawer('events')}
            handSlot={
              isLaptop ? (
                <div
                  data-testid="laptop-side-hand"
                  className="flex h-[252px] shrink-0 flex-col justify-between border-t border-night-rim/55 bg-night-deep/65 px-3 py-2.5"
                >
                  {self ? (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[0.64rem] font-extrabold uppercase tracking-[0.16em] text-moon-dim">
                          Your Hand
                        </span>
                        <motion.div
                          key={self.totalHonor}
                          initial={{ scale: 1.2 }}
                          animate={{ scale: 1 }}
                          transition={{ duration: 0.25 }}
                          className="inline-flex items-center gap-1 text-xs text-gold-bright"
                        >
                          <ShurikenTokenIcon className="h-3.5 w-3.5" />
                          <span className="font-bold">{self.totalHonor} pts</span>
                          {self.tokens.length > 0 && (
                            <span className="text-[0.68rem] text-moon-dim">
                              ({self.tokens.join('+')})
                            </span>
                          )}
                        </motion.div>
                      </div>

                      <div className="flex items-center">
                        <button
                          type="button"
                          data-testid="side-hand-house-chip"
                          onClick={() => {
                            soundManager.play('house-flip');
                            setOwnHouseHidden((h) => !h);
                          }}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-left text-xs font-bold shadow-sm transition ${
                            self.houseInspectionLocked && !self.seenHouseCard
                              ? 'border-seal-crimson/70 bg-seal-crimson/30 text-moon-cream'
                              : ownHouseHidden || !self.seenHouseCard
                                ? 'border-night-rim bg-night-slate text-moon-muted'
                                : houseBadgeClass(self.seenHouseCard)
                          }`}
                        >
                          {self.seenHouseCard && !ownHouseHidden && (
                            <HouseIcon house={self.seenHouseCard.house} className="h-3.5 w-3.5" />
                          )}
                          <span>
                            {self.houseInspectionLocked && !self.seenHouseCard
                              ? 'House: Covered'
                              : ownHouseHidden
                                ? 'House: Hidden'
                                : self.seenHouseCard
                                  ? `House: ${formatHouse(self.seenHouseCard)}`
                                  : 'House: —'}
                          </span>
                        </button>
                      </div>

                      <div
                        data-testid="hand-card-tray"
                        className="flex h-[166px] items-center justify-between gap-2"
                      >
                        {self.hand.length > 2
                          ? self.hand.map((card) => (
                              <NinjaCardFrame
                                key={card.id}
                                card={card}
                                customWidthPx={82}
                                enableHoverZoom
                                hoverPreviewSide="left"
                                onClick={() => setExplainCard(card)}
                                onExplain={setExplainCard}
                              />
                            ))
                          : [0, 1].map((slotIdx) => {
                              const card = self.hand[slotIdx] ?? null;
                              if (card) {
                                return (
                                  <NinjaCardFrame
                                    key={card.id}
                                    card={card}
                                    customWidthPx={118}
                                    enableHoverZoom
                                    hoverPreviewSide="left"
                                    onClick={() => setExplainCard(card)}
                                    onExplain={setExplainCard}
                                  />
                                );
                              }
                              return (
                                <div
                                  key={`empty-slot-${slotIdx}`}
                                  data-testid={`side-hand-empty-slot-${slotIdx}`}
                                  style={{ width: '118px', height: '165px' }}
                                  className="flex shrink-0 items-center justify-center rounded-xl border-2 border-dashed border-night-rim/55 bg-night-indigo/40 text-center text-xs font-semibold text-moon-dim"
                                >
                                  {slotIdx === 0 ? '1st pick' : '2nd pick'}
                                </div>
                              );
                            })}
                      </div>
                    </>
                  ) : (
                    <div className="flex h-full items-center justify-center text-center text-xs text-moon-muted">
                      Spectating · Public view
                    </div>
                  )}
                </div>
              ) : undefined
            }
          />
        )}
      </div>

      {/* Recent-Events Strip: always 1-line (28px) on phones, 2 lines on tablet portrait (1-line in focus), never on laptop */}
      {!showSidePanel && (
        <MobileRecentEventsStrip
          log={view.log}
          maxItems={isTabletPortrait ? 2 : 1}
          compactSingleLine={isPhone || tableFocusMode}
          onOpenFullLog={() => openDrawer('events')}
        />
      )}

      {/* Bottom Hand Tray:
          - Laptop (>= 1024px): removed (hand lives permanently inside the right side panel!)
          - Phones in focus mode: hidden
          - Phones in waiting mode: compact 64px card thumbnail bar (House & points stay in status line)
          - Tablet (768–1023px): House, points & cards grouped on the left */}
      {!phoneFocusMode && !isLaptop && (
        <footer
          data-testid="bottom-hand-tray"
          className={`safe-bottom relative z-30 shrink-0 border-t border-night-rim/55 bg-night-indigo/92 px-3 shadow-[0_-8px_22px_rgba(6,11,20,0.45)] backdrop-blur-md ${
            isPhone
              ? 'flex h-[64px] items-center'
              : self && self.hand.length === 0
                ? 'flex h-[56px] items-center py-1'
                : 'py-2'
          }`}
        >
          {self ? (
            isPhone ? (
              /* Compact 64px phone hand tray: full-width small card thumbnails with full readable names */
              <div
                data-testid="hand-card-tray"
                className="flex w-full items-center justify-center gap-2 overflow-hidden"
              >
                {self.hand.length === 0 ? (
                  <span className="text-xs text-moon-dim">No cards in hand</span>
                ) : (
                  self.hand.map((card) => {
                    const st = CATEGORY_STYLES[card.category];
                    const artBase = getCardArtBase(card.kind);
                    return (
                      <button
                        key={card.id}
                        type="button"
                        data-card-kind={card.kind}
                        onClick={() => setExplainCard(card)}
                        className={`flex h-[50px] min-w-0 flex-1 max-w-[180px] items-center gap-2 overflow-hidden rounded-xl border-2 bg-night-slate/92 px-1.5 text-left transition active:scale-[0.98] ${st.border}`}
                      >
                        <div className="relative h-[40px] w-[29px] shrink-0 overflow-hidden rounded-md bg-night-deep">
                          <img
                            src={`${artBase}-320.webp`}
                            alt=""
                            className="h-full w-full scale-[1.15] origin-top-left object-cover object-top"
                          />
                        </div>
                        <div className="min-w-0 flex-1 leading-tight">
                          <div
                            data-testid="card-name"
                            className="break-words text-[13px] font-bold leading-tight text-moon-cream"
                          >
                            {card.name}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1 text-[10px] font-semibold text-moon-dim">
                            <CategoryIcon category={card.category} className="h-2.5 w-2.5 shrink-0" />
                            <span>
                              {st.shortLabel}
                              {card.initiative !== null ? ` #${card.initiative}` : ''}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            ) : (
              /* Laptop / Tablet bottom bar: House, points & cards grouped cleanly on the LEFT */
              <div className="flex w-full items-center justify-start gap-4">
                <div className="flex shrink-0 items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      soundManager.play('house-flip');
                      setOwnHouseHidden((h) => !h);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-left text-xs font-bold shadow-sm transition ${
                      self.houseInspectionLocked && !self.seenHouseCard
                        ? 'border-seal-crimson/70 bg-seal-crimson/30 text-moon-cream'
                        : ownHouseHidden || !self.seenHouseCard
                          ? 'border-night-rim bg-night-slate text-moon-muted'
                          : houseBadgeClass(self.seenHouseCard)
                    }`}
                  >
                    {self.seenHouseCard && !ownHouseHidden && (
                      <HouseIcon house={self.seenHouseCard.house} className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {self.houseInspectionLocked && !self.seenHouseCard
                        ? 'House: Covered'
                        : ownHouseHidden
                          ? 'House: Hidden'
                          : self.seenHouseCard
                            ? formatHouse(self.seenHouseCard)
                            : 'House: —'}
                    </span>
                  </button>

                  <motion.div
                    key={self.totalHonor}
                    initial={{ scale: 1.2 }}
                    animate={{ scale: 1 }}
                    transition={{ duration: 0.25 }}
                    className="inline-flex items-center gap-1.5 text-xs text-gold-bright"
                  >
                    <ShurikenTokenIcon className="h-4 w-4" />
                    <span className="font-bold">{self.totalHonor} pts</span>
                    {self.tokens.length > 0 && (
                      <span className="text-moon-dim">
                        ({self.tokens.join('+')})
                      </span>
                    )}
                  </motion.div>
                </div>

                <div
                  data-testid="hand-card-tray"
                  className="flex min-w-0 items-center gap-2.5 px-1 py-0.5"
                >
                  {self.hand.length === 0 ? (
                    <span className="text-xs text-moon-dim">No cards in hand</span>
                  ) : (
                    self.hand.map((card) => (
                      <NinjaCardFrame
                        key={card.id}
                        card={card}
                        size="sm"
                        enableHoverZoom
                        onClick={() => setExplainCard(card)}
                        onExplain={setExplainCard}
                      />
                    ))
                  )}
                </div>
              </div>
            )
          ) : (
            <div className="w-full text-center text-xs text-moon-muted">
              Spectator Mode · Public table view only
            </div>
          )}
        </footer>
      )}

      <IntelDrawer
        key={intelOpen ? `open-${intelInitialTab}` : 'closed'}
        open={intelOpen}
        initialTab={intelInitialTab}
        onClose={() => setIntelOpen(false)}
        roundNumber={view.roundNumber}
        players={view.players}
        knowledge={self?.knowledge ?? []}
        shapeshifterActed={self?.shapeshifterActedThisRound ?? false}
        log={view.log}
      />

      {/* Reopened "Last night" recap modal when viewed outside Dawn */}
      {recapModalOpen && lastCompletedNight.round > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Last Night Recap"
          data-testid="last-night-recap-modal"
          onClick={() => setRecapModalOpen(false)}
          className="fixed inset-0 z-50 flex items-end justify-center bg-night-deep/80 p-3 backdrop-blur-sm sm:items-center"
        >
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[85dvh] overflow-hidden"
          >
            <DawnRecapBody
              roundNumber={lastCompletedNight.round}
              players={
                savedRoundSnapshot?.round === lastCompletedNight.round
                  ? savedRoundSnapshot.players
                  : view.players
              }
              summary={
                savedRoundSnapshot?.round === lastCompletedNight.round
                  ? savedRoundSnapshot.summary
                  : view.lastRoundSummary
              }
              events={lastCompletedNight.events}
              isPhone={isPhone}
              onDismiss={() => setRecapModalOpen(false)}
            />
          </motion.div>
        </div>
      )}

      <SeatNotesModal
        player={
          activeNotesPlayerId
            ? (view.players.find((p) => p.id === activeNotesPlayerId) ?? null)
            : null
        }
        notes={
          activeNotesPlayerId
            ? (notesByPlayerId[activeNotesPlayerId] ?? null)
            : null
        }
        variant={isLaptop ? 'modal' : 'sheet'}
        isSelf={activeNotesPlayerId !== null && activeNotesPlayerId === playerId}
        noteText={
          activeNotesPlayerId ? (seatNoteTexts[activeNotesPlayerId] ?? '') : ''
        }
        onSetNoteText={handleSetNoteText}
        onSetGuess={handleSetGuess}
        onClose={() => setActiveNotesPlayerId(null)}
      />

      <CardExplainModal card={explainCard} onClose={() => setExplainCard(null)} />
    </div>
  );
}
