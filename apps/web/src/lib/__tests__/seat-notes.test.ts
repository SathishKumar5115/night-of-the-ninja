import { describe, expect, it } from 'vitest';
import type { NinjaCard, PlayerGameView, PublicPlayerView } from '@notn/shared';
import { DEFAULT_ROOM_SETTINGS } from '@notn/shared';
import { buildSeatNotes, formatHouseShort } from '../seat-notes.js';

const TROUBLEMAKER_3: NinjaCard = {
  id: 'troublemaker-3',
  kind: 'TROUBLEMAKER',
  category: 'TRICKSTER',
  name: 'Troublemaker',
  initiative: 3,
  description: "Look at another player's HOUSE card. You may reveal it.",
};

const SPY_2: NinjaCard = {
  id: 'spy-2',
  kind: 'SPY',
  category: 'SPY',
  name: 'Spy',
  initiative: 2,
  description: "Look at another player's HOUSE card.",
};

function makeView(overrides?: Partial<PlayerGameView>): PlayerGameView {
  const players: PublicPlayerView[] = [
    {
      id: 'p1',
      name: 'Healer',
      seat: 0,
      connected: true,
      alive: true,
      tokenCount: 0,
      revealedHouse: null,
      playedCards: [],
      handCount: 2,
      finalTokens: null,
      finalScore: null,
    },
    {
      id: 'p2',
      name: 'Bot 2',
      seat: 1,
      connected: true,
      alive: true,
      tokenCount: 1,
      revealedHouse: null,
      playedCards: [],
      handCount: 2,
      finalTokens: null,
      finalScore: null,
    },
    {
      id: 'p3',
      name: 'Bot 3',
      seat: 2,
      connected: true,
      alive: true,
      tokenCount: 0,
      revealedHouse: null,
      playedCards: [],
      handCount: 2,
      finalTokens: null,
      finalScore: null,
    },
  ];
  return {
    roomCode: 'TEST',
    rulesVersion: '1.0.0-v1',
    stepId: 'step-1',
    hostId: 'p1',
    settings: DEFAULT_ROOM_SETTINGS,
    phase: 'NIGHT_TRICKSTER',
    nightStep: 'RESOLVE',
    roundNumber: 1,
    deadline: null,
    paused: false,
    submissionProgress: null,
    players,
    self: {
      id: 'p1',
      seenHouseCard: { id: 'lotus-1', house: 'LOTUS', rank: 1 },
      houseInspectionLocked: false,
      hand: [],
      tokens: [],
      totalHonor: 0,
      knowledge: [],
      draftPack: null,
      shapeshifterActedThisRound: false,
    },
    prompt: null,
    remainingTokensCount: 30,
    discardCount: 2,
    lastRoundSummary: null,
    winnerIds: [],
    finalStandings: null,
    log: [],
    ...overrides,
  };
}

describe('buildSeatNotes deduplication, eye badges, and played-card public facts', () => {
  it('deduplicates repeated private House facts and emits a private crossed-eye badge', () => {
    const crane2 = { id: 'crane-2', house: 'CRANE' as const, rank: 2 as const };
    const view = makeView({
      self: {
        id: 'p1',
        seenHouseCard: { id: 'lotus-1', house: 'LOTUS', rank: 1 },
        houseInspectionLocked: false,
        hand: [],
        tokens: [],
        totalHonor: 0,
        knowledge: [
          {
            id: 'k-1',
            round: 1,
            kind: 'SPY_PEEK',
            targetId: 'p2',
            houseCard: crane2,
            seenBeforeSwap: true,
          },
          {
            id: 'k-2',
            round: 1,
            kind: 'TROUBLEMAKER_PEEK',
            targetId: 'p2',
            houseCard: crane2,
            revealed: false,
            seenBeforeSwap: false,
          },
        ],
        draftPack: null,
        shapeshifterActedThisRound: false,
      },
    });

    const summary = buildSeatNotes(view.players[1]!, view, null);
    expect(summary.privateNotes).toHaveLength(1);
    expect(summary.privateNotes[0]!.text).toBe('Crane #2');
    expect(summary.privateNotes[0]!.sourceText).toBe('From your Troublemaker, night 3');
    expect(summary.privateNotes[0]!.staleAfterSwap).toBe(false);
    expect(summary.houseIntel).toEqual({
      visibility: 'private',
      houseCard: crane2,
      staleAfterSwap: false,
    });
    expect(formatHouseShort(crane2)).toBe('Crane 2');
  });

  it('prefers public open-eye badge when a House is publicly revealed, even with private intel', () => {
    const lotus1 = { id: 'lotus-1', house: 'LOTUS' as const, rank: 1 as const };
    const view = makeView({
      self: {
        id: 'p1',
        seenHouseCard: { id: 'crane-1', house: 'CRANE', rank: 1 },
        houseInspectionLocked: false,
        hand: [],
        tokens: [],
        totalHonor: 0,
        knowledge: [
          {
            id: 'k-1',
            round: 1,
            kind: 'SPY_PEEK',
            targetId: 'p2',
            houseCard: lotus1,
          },
        ],
        draftPack: null,
        shapeshifterActedThisRound: false,
      },
    });
    view.players[1]!.revealedHouse = lotus1;

    const summary = buildSeatNotes(view.players[1]!, view, null);
    expect(summary.houseIntel).toEqual({
      visibility: 'public',
      houseCard: lotus1,
    });
  });

  it('shows no House eye badge when only non-House private intel (token peek) exists', () => {
    const view = makeView({
      self: {
        id: 'p1',
        seenHouseCard: { id: 'crane-1', house: 'CRANE', rank: 1 },
        houseInspectionLocked: false,
        hand: [],
        tokens: [],
        totalHonor: 0,
        knowledge: [
          {
            id: 'k-tok',
            round: 1,
            kind: 'SPIRIT_MERCHANT_TOKEN',
            targetId: 'p2',
            tokenIndex: 0,
            tokenValue: 4,
          },
        ],
        draftPack: null,
        shapeshifterActedThisRound: false,
      },
    });

    const summary = buildSeatNotes(view.players[1]!, view, null);
    expect(summary.houseIntel).toBeNull();
    expect(summary.privateNotes).toHaveLength(1);
    expect(summary.privateNotes[0]!.detailText).toContain('Honor token #1: 4 pts');
  });

  it('lists played cards by full name with target in Everyone Knows and hover tooltip', () => {
    const view = makeView({
      log: [
        {
          id: 'l-1',
          round: 1,
          phase: 'NIGHT_TRICKSTER',
          timestamp: 1000,
          text: "Bot 3's Troublemaker exposes Bot 2: Crane #1",
          isPrivate: false,
        },
      ],
    });
    view.players[2]!.playedCards = [SPY_2, TROUBLEMAKER_3];

    const summary = buildSeatNotes(view.players[2]!, view, null);
    expect(summary.publicNotes).toContain('Played Spy #2');
    expect(summary.publicNotes).toContain('Played Troublemaker #3 on Bot 2');
    expect(summary.publicFacts.filter((f) => f.card)).toHaveLength(2);
    expect(summary.tooltipText).toContain('Played Troublemaker #3 on Bot 2');
  });
});
