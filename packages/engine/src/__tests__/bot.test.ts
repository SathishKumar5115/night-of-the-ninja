import { describe, expect, it } from 'vitest';
import {
  applyAction,
  applyActionOrThrow,
  chooseBotAction,
  createInitialGameState,
  playerNeedsAction,
  projectStateForPlayer,
} from '../index.js';

describe('chooseBotAction (exported view-only bot player)', () => {
  it('returns only legal actions and completes 200 simulated games across 4 to 11 players', () => {
    for (let gameIdx = 0; gameIdx < 200; gameIdx++) {
      const playerCount = 4 + (gameIdx % 8); // 4..11
      const seed = 10_000 + gameIdx * 97;
      let state = createInitialGameState({
        roomCode: `B${String(gameIdx).padStart(3, '0')}`,
        seed,
      });
      let clock = 1_000;
      for (let i = 0; i < playerCount; i++) {
        state = applyActionOrThrow(
          state,
          { type: 'JOIN_PLAYER', playerId: `p${i + 1}`, name: `Bot ${i + 1}` },
          clock++,
        );
        state = applyActionOrThrow(
          state,
          { type: 'TOGGLE_LOBBY_READY', playerId: `p${i + 1}` },
          clock++,
        );
      }
      state = applyActionOrThrow(state, { type: 'START_GAME', playerId: 'p1' }, clock++);

      let botSeed = seed ^ 0x5a5a5a5a;
      let steps = 0;
      while (state.phase !== 'GAME_OVER' && steps < 2_500) {
        steps++;
        let acted = false;
        for (const p of state.players) {
          const view = projectStateForPlayer(state, p.id);
          if (!playerNeedsAction(view)) continue;
          const pick = chooseBotAction(view, botSeed);
          botSeed = pick.nextSeed;
          if (!pick.action) {
            // Only permitted to pass/skip when self was the sole remaining target
            expect(view.prompt?.kind).toBe('PICK_TARGET');
            continue;
          }
          // Bots must NEVER target themselves on any card
          if (pick.action.type === 'SELECT_TARGET') {
            expect(pick.action.targetId).not.toBe(p.id);
          } else if (pick.action.type === 'SELECT_TWO_TARGETS') {
            expect(pick.action.targetAId).not.toBe(p.id);
            expect(pick.action.targetBId).not.toBe(p.id);
          } else if (pick.action.type === 'SPIRIT_MERCHANT_PEEK') {
            expect(pick.action.targetId).not.toBe(p.id);
          } else if (pick.action.type === 'THIEF_STEAL' && pick.action.targetId) {
            expect(pick.action.targetId).not.toBe(p.id);
          } else if (pick.action.type === 'SHINOBI_DECIDE') {
            if (view.prompt?.kind === 'SHINOBI_DECIDE_KILL' && view.prompt.targetId === p.id) {
              expect(pick.action.kill).toBe(false);
            }
          }
          const res = applyAction(state, pick.action, clock);
          expect(res.ok).toBe(true);
          if (!res.ok) throw new Error(`Illegal bot action: ${res.code} ${res.error}`);
          state = res.state;
          clock += 100;
          acted = true;
          break;
        }
        if (!acted) {
          const res = applyAction(
            state,
            { type: 'ADVANCE_TIMEOUT', stepId: state.stepId },
            clock + 5_000,
          );
          expect(res.ok).toBe(true);
          if (!res.ok) throw new Error(`Timeout failed: ${res.code} ${res.error}`);
          state = res.state;
          clock += 5_000;
        }
      }

      expect(state.phase).toBe('GAME_OVER');
      expect(state.winnerIds.length).toBeGreaterThanOrEqual(1);
    }
  }, 30_000);

  it('never targets itself when only self is left or when self is in validTargetIds', () => {
    let state = createInitialGameState({ roomCode: 'SELF', seed: 777 });
    for (let i = 0; i < 4; i++) {
      state = applyActionOrThrow(state, {
        type: 'JOIN_PLAYER',
        playerId: `p${i + 1}`,
        name: `Bot ${i + 1}`,
      });
      state = applyActionOrThrow(state, { type: 'TOGGLE_LOBBY_READY', playerId: `p${i + 1}` });
    }
    state = applyActionOrThrow(state, { type: 'START_GAME', playerId: 'p1' });
    const baseView = projectStateForPlayer(state, 'p1');

    // 1. PICK_TARGET with self + others -> NEVER picks self across 100 seeds
    for (let s = 1; s <= 100; s++) {
      const res = chooseBotAction(
        {
          ...baseView,
          prompt: {
            kind: 'PICK_TARGET',
            cardKind: 'SHINOBI',
            validTargetIds: ['p1', 'p2', 'p3'],
          },
        },
        s * 131,
      );
      expect(res.action?.type).toBe('SELECT_TARGET');
      if (res.action?.type === 'SELECT_TARGET') {
        expect(res.action.targetId).not.toBe('p1');
      }
    }

    // 2. PICK_TARGET with ONLY self -> passes (returns null) instead of killing itself
    const soleTargetRes = chooseBotAction(
      {
        ...baseView,
        prompt: {
          kind: 'PICK_TARGET',
          cardKind: 'BLIND_ASSASSIN',
          validTargetIds: ['p1'],
        },
      },
      42,
    );
    expect(soleTargetRes.action).toBeNull();

    // 3. DECLARE_PHASE when no other living player exists -> passes []
    const soloDeclareRes = chooseBotAction(
      {
        ...baseView,
        players: baseView.players.map((p) => ({ ...p, alive: p.id === 'p1' })),
        prompt: {
          kind: 'DECLARE_PHASE',
          canAct: true,
          alreadyDeclared: false,
          matchingCardIds: ['shinobi-1'],
        },
      },
      42,
    );
    expect(soloDeclareRes.action).toEqual({
      type: 'DECLARE_PHASE_CARDS',
      playerId: 'p1',
      cardIds: [],
      stepId: baseView.stepId,
    });
  });

  it('supports keepLobbyOrder setting without changing normal shuffled starts', () => {
    let kept = createInitialGameState({
      roomCode: 'KEEP',
      seed: 12345,
      settings: { keepLobbyOrder: true },
    });
    const names = ['Admin', 'Bot 2', 'Bot 3', 'Bot 4', 'Bot 5'];
    for (let i = 0; i < names.length; i++) {
      kept = applyActionOrThrow(kept, {
        type: 'JOIN_PLAYER',
        playerId: `p${i + 1}`,
        name: names[i]!,
      });
      kept = applyActionOrThrow(kept, {
        type: 'TOGGLE_LOBBY_READY',
        playerId: `p${i + 1}`,
      });
    }
    kept = applyActionOrThrow(kept, { type: 'START_GAME', playerId: 'p1' });
    expect(kept.players.map((p) => p.name)).toEqual(names);
  });
});
