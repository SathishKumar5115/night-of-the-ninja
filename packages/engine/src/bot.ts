import type { GameAction, PlayerGameView } from '@notn/shared';
import { nextInt } from './rng.js';

/**
 * Returns true if the player represented by `view` currently has an interactive
 * decision required from them (never inspects server-only state).
 */
export function playerNeedsAction(view: PlayerGameView): boolean {
  const pr = view.prompt;
  if (!pr || !view.self) return false;
  if (pr.kind === 'HOUSE_VIEW') return !pr.ready;
  if (pr.kind === 'DRAFT_PICK') return !pr.alreadyPicked;
  if (pr.kind === 'DECLARE_PHASE') return pr.canAct && !pr.alreadyDeclared;
  return (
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
  );
}

/**
 * Picks a legal action for a bot using ONLY that bot's own projected `PlayerGameView`
 * and a deterministic RNG seed (never sees hidden Houses, hands, discard, or token values).
 * Returns `{ action: null, nextSeed }` when this bot does not currently need to act.
 */
export function chooseBotAction(
  view: PlayerGameView,
  rngSeed: number,
): { action: GameAction | null; nextSeed: number } {
  let seed = rngSeed;
  if (!view.self || !view.prompt || !playerNeedsAction(view)) {
    return { action: null, nextSeed: seed };
  }

  const playerId = view.self.id;
  const stepId = view.stepId;
  const prompt = view.prompt;

  switch (prompt.kind) {
    case 'HOUSE_VIEW':
      return {
        action: { type: 'READY_HOUSE_VIEW', playerId, stepId },
        nextSeed: seed,
      };

    case 'DRAFT_PICK': {
      const pack = view.self.draftPack ?? [];
      if (pack.length === 0) return { action: null, nextSeed: seed };
      const idx = nextInt(seed, pack.length);
      seed = idx.nextSeed;
      return {
        action: { type: 'DRAFT_PICK', playerId, cardId: pack[idx.value]!.id, stepId },
        nextSeed: seed,
      };
    }

    case 'DECLARE_PHASE': {
      const matching = prompt.matchingCardIds;
      const otherLivingPlayers = view.players.filter(
        (p) => p.alive && p.id !== playerId,
      );
      // Never declare a kill/target card if no other living player exists (would force self-targeting)
      if (otherLivingPlayers.length === 0) {
        return {
          action: { type: 'DECLARE_PHASE_CARDS', playerId, cardIds: [], stepId },
          nextSeed: seed,
        };
      }
      const chosen: string[] = [];
      for (const id of matching) {
        // 75% chance to play each matching card so cards see lively action
        const r = nextInt(seed, 4);
        seed = r.nextSeed;
        if (r.value > 0) chosen.push(id);
      }
      return {
        action: { type: 'DECLARE_PHASE_CARDS', playerId, cardIds: chosen, stepId },
        nextSeed: seed,
      };
    }

    case 'PICK_TARGET': {
      // Bots never target themselves (Blind Assassin, Shinobi, Judge, Spy, Mystic, Troublemaker)
      const nonSelfTargets = prompt.validTargetIds.filter((id) => id !== playerId);
      if (nonSelfTargets.length === 0) return { action: null, nextSeed: seed };
      const idx = nextInt(seed, nonSelfTargets.length);
      seed = idx.nextSeed;
      return {
        action: {
          type: 'SELECT_TARGET',
          playerId,
          targetId: nonSelfTargets[idx.value]!,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'PICK_TWO_TARGETS': {
      // Bots never include themselves in Shapeshifter peek/swap
      const pool = prompt.validTargetIds.filter((id) => id !== playerId);
      if (pool.length < 2) return { action: null, nextSeed: seed };
      const idxA = nextInt(seed, pool.length);
      seed = idxA.nextSeed;
      const [targetAId] = pool.splice(idxA.value, 1);
      const idxB = nextInt(seed, pool.length);
      seed = idxB.nextSeed;
      const targetBId = pool[idxB.value]!;
      return {
        action: {
          type: 'SELECT_TWO_TARGETS',
          playerId,
          targetAId: targetAId!,
          targetBId,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'DECIDE_SWAP': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: {
          type: 'SHAPESHIFTER_DECIDE',
          playerId,
          swap: r.value === 1,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'GRAVE_DIGGER_PICK': {
      if (prompt.offeredCards.length === 0) return { action: null, nextSeed: seed };
      const idx = nextInt(seed, prompt.offeredCards.length);
      seed = idx.nextSeed;
      const card = prompt.offeredCards[idx.value]!;
      const canPlayNow = prompt.immediatelyPlayableCardIds.includes(card.id);
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: {
          type: 'GRAVE_DIGGER_PICK',
          playerId,
          cardId: card.id,
          playImmediately: canPlayNow && r.value === 1,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'DECIDE_REVEAL': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: {
          type: 'TROUBLEMAKER_DECIDE',
          playerId,
          reveal: r.value === 1,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'SPIRIT_MERCHANT_PEEK': {
      const nonSelfTargets = prompt.validTargetIds.filter((id) => id !== playerId);
      if (nonSelfTargets.length === 0) return { action: null, nextSeed: seed };
      const tIdx = nextInt(seed, nonSelfTargets.length);
      seed = tIdx.nextSeed;
      const targetId = nonSelfTargets[tIdx.value]!;
      const targetPub = view.players.find((p) => p.id === targetId);
      const canPeekToken = (targetPub?.tokenCount ?? 0) > 0;
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      if (canPeekToken && r.value === 1) {
        const tokIdx = nextInt(seed, targetPub!.tokenCount);
        seed = tokIdx.nextSeed;
        return {
          action: {
            type: 'SPIRIT_MERCHANT_PEEK',
            playerId,
            targetId,
            peekType: 'TOKEN',
            tokenIndex: tokIdx.value,
            stepId,
          },
          nextSeed: seed,
        };
      }
      return {
        action: {
          type: 'SPIRIT_MERCHANT_PEEK',
          playerId,
          targetId,
          peekType: 'HOUSE',
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'SPIRIT_MERCHANT_SWAP': {
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      if (r.value === 1 && prompt.myTokenCount > 0 && prompt.theirTokenCount > 0) {
        const myIdx = nextInt(seed, prompt.myTokenCount);
        seed = myIdx.nextSeed;
        const theirIdx = nextInt(seed, prompt.theirTokenCount);
        seed = theirIdx.nextSeed;
        return {
          action: {
            type: 'SPIRIT_MERCHANT_SWAP',
            playerId,
            swap: true,
            myTokenIndex: myIdx.value,
            theirTokenIndex: theirIdx.value,
            stepId,
          },
          nextSeed: seed,
        };
      }
      return {
        action: { type: 'SPIRIT_MERCHANT_SWAP', playerId, swap: false, stepId },
        nextSeed: seed,
      };
    }

    case 'THIEF_STEAL': {
      const nonSelfTargets = prompt.validTargetIds.filter((id) => id !== playerId);
      const r = nextInt(seed, 4);
      seed = r.nextSeed;
      if (r.value === 0 || nonSelfTargets.length === 0) {
        return {
          action: { type: 'THIEF_STEAL', playerId, targetId: null, stepId },
          nextSeed: seed,
        };
      }
      const tIdx = nextInt(seed, nonSelfTargets.length);
      seed = tIdx.nextSeed;
      const targetId = nonSelfTargets[tIdx.value]!;
      const targetPub = view.players.find((p) => p.id === targetId);
      const tokCount = Math.max(1, targetPub?.tokenCount ?? 1);
      const tokIdx = nextInt(seed, tokCount);
      seed = tokIdx.nextSeed;
      return {
        action: {
          type: 'THIEF_STEAL',
          playerId,
          targetId,
          theirTokenIndex: tokIdx.value,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'SHINOBI_DECIDE_KILL': {
      // Defensive guard: a bot must never choose to kill itself
      if (prompt.targetId === playerId) {
        return {
          action: { type: 'SHINOBI_DECIDE', playerId, kill: false, stepId },
          nextSeed: seed,
        };
      }
      const r = nextInt(seed, 2);
      seed = r.nextSeed;
      return {
        action: {
          type: 'SHINOBI_DECIDE',
          playerId,
          kill: r.value === 1,
          stepId,
        },
        nextSeed: seed,
      };
    }

    case 'REACT_TO_KILL': {
      if (prompt.playableReactionCardIds.length === 0) {
        return {
          action: { type: 'REACT_TO_KILL', playerId, cardId: null, stepId },
          nextSeed: seed,
        };
      }
      // 80% chance to use a reaction card if held
      const r = nextInt(seed, 5);
      seed = r.nextSeed;
      if (r.value === 0) {
        return {
          action: { type: 'REACT_TO_KILL', playerId, cardId: null, stepId },
          nextSeed: seed,
        };
      }
      const cIdx = nextInt(seed, prompt.playableReactionCardIds.length);
      seed = cIdx.nextSeed;
      return {
        action: {
          type: 'REACT_TO_KILL',
          playerId,
          cardId: prompt.playableReactionCardIds[cIdx.value]!,
          stepId,
        },
        nextSeed: seed,
      };
    }

    default:
      return { action: null, nextSeed: seed };
  }
}
