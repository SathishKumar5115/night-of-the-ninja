import type {
  House,
  HouseCard,
  PlayerGameView,
  PlayerKnowledgeEntry,
  PublicPlayerView,
} from '@notn/shared';
import { formatCardLabel, formatHouse } from './theme.js';

export type SeatGuess = House;

export interface PrivateSeatNote {
  id: string;
  /** Canonical deduplication key per seat (player + kind + value) */
  factKey: string;
  /** Short badge text for laptop inline seats, e.g. "Crane #1" or "holds Thief #5" */
  text: string;
  /** Richer human-readable line for the phone/tablet player sheet */
  detailText: string;
  /** Small grey source line, e.g. "From your Mystic, night 2" */
  sourceText: string;
  staleAfterSwap?: boolean;
}

export interface PlayerStripRing {
  /** solid = everyone knows; dashed = only you know; none = no intel */
  style: 'solid' | 'dashed' | 'none';
  /** House colour when known, or null for gold */
  house: House | null;
}

export interface SeatNotesSummary {
  privateNotes: PrivateSeatNote[];
  publicNotes: string[];
  guess: SeatGuess | null;
  hasPrivateIntel: boolean;
  hasAnyNote: boolean;
  knownPrivateHouse: HouseCard | null;
  stripRing: PlayerStripRing;
}

export function formatGuessLabel(guess: SeatGuess): string {
  if (guess === 'LOTUS') return 'Lotus?';
  if (guess === 'CRANE') return 'Crane?';
  return 'Ronin?';
}

export function guessBadgeClass(guess: SeatGuess): string {
  if (guess === 'LOTUS') {
    return 'border-dashed border-sky-400/75 bg-sky-500/15 text-sky-100';
  }
  if (guess === 'CRANE') {
    return 'border-dashed border-rose-400/75 bg-rose-500/15 text-rose-100';
  }
  return 'border-dashed border-purple-400/75 bg-purple-500/15 text-purple-100';
}

function formatRichHouse(card: HouseCard): string {
  if (card.house === 'RONIN') return 'Ronin';
  const name = card.house === 'LOTUS' ? 'House Lotus' : 'House Crane';
  return card.rank === 1
    ? `${name} #1, House Leader`
    : `${name} #${card.rank}`;
}

function extractPrivateNotesForTarget(
  targetId: string,
  knowledge: readonly PlayerKnowledgeEntry[],
): { notes: PrivateSeatNote[]; latestHouse: HouseCard | null } {
  // Deduplicate by canonical fact key (kind + normalized value), keeping the newest entry
  const dedupMap = new Map<string, PrivateSeatNote>();
  let latestHouse: HouseCard | null = null;

  const upsert = (note: PrivateSeatNote) => {
    // Delete then re-insert so map preserves newest ordering
    if (dedupMap.has(note.factKey)) {
      dedupMap.delete(note.factKey);
    }
    dedupMap.set(note.factKey, note);
  };

  for (const k of knowledge) {
    switch (k.kind) {
      case 'SPY_PEEK':
        if (k.targetId === targetId) {
          latestHouse = k.houseCard;
          upsert({
            id: k.id,
            factKey: `house:${k.houseCard.id}`,
            text: formatHouse(k.houseCard),
            detailText: formatRichHouse(k.houseCard),
            sourceText: 'From your Spy, night 1',
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'MYSTIC_PEEK':
        if (k.targetId === targetId) {
          latestHouse = k.houseCard;
          upsert({
            id: `${k.id}-h`,
            factKey: `house:${k.houseCard.id}`,
            text: formatHouse(k.houseCard),
            detailText: formatRichHouse(k.houseCard),
            sourceText: 'From your Mystic, night 2',
            staleAfterSwap: k.seenBeforeSwap,
          });
          upsert({
            id: `${k.id}-c`,
            factKey: `card:${k.ninjaCard?.id ?? 'none'}`,
            text: k.ninjaCard
              ? `holds ${formatCardLabel(k.ninjaCard)}`
              : 'no unplayed cards',
            detailText: k.ninjaCard
              ? `Holds ${formatCardLabel(k.ninjaCard)}`
              : 'No unplayed cards',
            sourceText: 'From your Mystic, night 2',
          });
        }
        break;

      case 'TROUBLEMAKER_PEEK':
        if (k.targetId === targetId) {
          latestHouse = k.houseCard;
          upsert({
            id: k.id,
            factKey: `house:${k.houseCard.id}`,
            text: formatHouse(k.houseCard),
            detailText: formatRichHouse(k.houseCard),
            sourceText: 'From your Troublemaker, night 3',
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'SHAPESHIFTER_RESULT':
        if (k.targetAId === targetId) {
          const current = k.swapped === true ? k.houseB : k.houseA;
          latestHouse = current;
          upsert({
            id: `${k.id}-a`,
            factKey: `house:${current.id}`,
            text:
              k.swapped === true
                ? `now ${formatHouse(current)}`
                : formatHouse(current),
            detailText:
              k.swapped === true
                ? `Now ${formatRichHouse(current)}`
                : formatRichHouse(current),
            sourceText: 'From your Shapeshifter, night 3',
            staleAfterSwap: k.seenBeforeSwapA,
          });
        } else if (k.targetBId === targetId) {
          const current = k.swapped === true ? k.houseA : k.houseB;
          latestHouse = current;
          upsert({
            id: `${k.id}-b`,
            factKey: `house:${current.id}`,
            text:
              k.swapped === true
                ? `now ${formatHouse(current)}`
                : formatHouse(current),
            detailText:
              k.swapped === true
                ? `Now ${formatRichHouse(current)}`
                : formatRichHouse(current),
            sourceText: 'From your Shapeshifter, night 3',
            staleAfterSwap: k.seenBeforeSwapB,
          });
        }
        break;

      case 'SPIRIT_MERCHANT_HOUSE':
        if (k.targetId === targetId) {
          latestHouse = k.houseCard;
          upsert({
            id: k.id,
            factKey: `house:${k.houseCard.id}`,
            text: formatHouse(k.houseCard),
            detailText: formatRichHouse(k.houseCard),
            sourceText: 'From your Spirit Merchant, night 3',
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'SPIRIT_MERCHANT_TOKEN':
        if (k.targetId === targetId) {
          upsert({
            id: k.id,
            factKey: `token:${k.tokenIndex}:${k.tokenValue}`,
            text: `token #${k.tokenIndex + 1}: ${k.tokenValue} pts`,
            detailText: `Honor token #${k.tokenIndex + 1}: ${k.tokenValue} pts`,
            sourceText: 'From your Spirit Merchant, night 3',
          });
        }
        break;

      case 'SHINOBI_PEEK':
        if (k.targetId === targetId) {
          latestHouse = k.houseCard;
          upsert({
            id: k.id,
            factKey: `house:${k.houseCard.id}`,
            text: formatHouse(k.houseCard),
            detailText: formatRichHouse(k.houseCard),
            sourceText: 'From your Shinobi, night 5',
            staleAfterSwap: k.seenBeforeSwap,
          });
        }
        break;

      case 'GRAVE_DIGGER_PICK':
        // Self-only discard pickup, not tied to another seat
        break;
    }
  }

  return { notes: Array.from(dedupMap.values()), latestHouse };
}

export function buildSeatNotes(
  player: PublicPlayerView,
  view: PlayerGameView,
  guess: SeatGuess | null,
): SeatNotesSummary {
  const { notes: privateNotes, latestHouse } = extractPrivateNotesForTarget(
    player.id,
    view.self?.knowledge ?? [],
  );

  const publicNotes: string[] = [];
  if (player.revealedHouse) {
    publicNotes.push(`House: ${formatRichHouse(player.revealedHouse)}`);
  }
  for (const c of player.playedCards) {
    publicNotes.push(
      c.category === 'REACTION'
        ? `Showed ${c.name}`
        : `Played ${formatCardLabel(c)}`,
    );
  }
  if (!player.alive) {
    publicNotes.push('Out this round');
  }

  // Ring indicator for phone/tablet player strip:
  // Solid ring = everyone knows (publicly exposed/revealed House); wins if both apply.
  // Dashed ring = only you know something about them.
  const stripRing: PlayerStripRing = player.revealedHouse
    ? { style: 'solid', house: player.revealedHouse.house }
    : privateNotes.length > 0
      ? { style: 'dashed', house: latestHouse?.house ?? null }
      : { style: 'none', house: null };

  return {
    privateNotes,
    publicNotes,
    guess,
    hasPrivateIntel: privateNotes.length > 0,
    hasAnyNote:
      privateNotes.length > 0 || publicNotes.length > 0 || guess !== null,
    knownPrivateHouse: latestHouse,
    stripRing,
  };
}
