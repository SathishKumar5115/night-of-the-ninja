import type {
  House,
  HouseCard,
  NinjaCard,
  PlayerGameView,
  PlayerKnowledgeEntry,
  PublicLogEntry,
  PublicPlayerView,
} from '@notn/shared';
import { formatCardLabel, formatHouse } from './theme.js';

export type SeatGuess = House;

export interface PrivateSeatNote {
  id: string;
  /** Canonical deduplication key per seat (player + kind + value) */
  factKey: string;
  /** Short badge text, e.g. "Crane #1" or "holds Thief #5" */
  text: string;
  /** Richer human-readable line for the player sheet & tooltip */
  detailText: string;
  /** Small grey source line, e.g. "From your Mystic, night 2" */
  sourceText: string;
  staleAfterSwap?: boolean;
}

export interface HouseIntelBadge {
  /** 'public' = everyone knows (open eye); 'private' = only you know (crossed eye). Public wins if both apply. */
  visibility: 'public' | 'private';
  houseCard: HouseCard;
  staleAfterSwap?: boolean;
}

export interface PublicFactItem {
  id: string;
  text: string;
  card?: NinjaCard;
  houseCard?: HouseCard;
}

export interface SeatNotesSummary {
  privateNotes: PrivateSeatNote[];
  publicNotes: string[];
  publicFacts: PublicFactItem[];
  guess: SeatGuess | null;
  hasPrivateIntel: boolean;
  hasAnyNote: boolean;
  knownPrivateHouse: HouseCard | null;
  /** Eye badge for known House (null if viewer only knows a card/token and not their House) */
  houseIntel: HouseIntelBadge | null;
  /** Multi-line plain hover tooltip for laptop seat chips */
  tooltipText: string;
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

/** Compact House label for eye badges: "Lotus 1", "Crane 2", "Ronin". */
export function formatHouseShort(card: HouseCard): string {
  if (card.house === 'RONIN') return 'Ronin';
  return `${card.house === 'LOTUS' ? 'Lotus' : 'Crane'} ${card.rank}`;
}

export function houseTextColorClass(house: House): string {
  if (house === 'LOTUS') return 'text-sky-300';
  if (house === 'CRANE') return 'text-rose-300';
  return 'text-purple-300';
}

export function houseDotColorClass(house: House): string {
  if (house === 'LOTUS') return 'bg-sky-400';
  if (house === 'CRANE') return 'bg-rose-400';
  return 'bg-purple-400';
}

function formatRichHouse(card: HouseCard): string {
  if (card.house === 'RONIN') return 'Ronin';
  const name = card.house === 'LOTUS' ? 'House Lotus' : 'House Crane';
  return card.rank === 1
    ? `${name} #1, House Leader`
    : `${name} #${card.rank}`;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds the public target(s) a player used a played card on this round from public logs
 * (or the currently resolving prompt), so the player sheet can say e.g.
 * "Played Troublemaker #3 on Bot 2". Never reads private data.
 */
function findPublicTargetsForPlayedCard(
  player: PublicPlayerView,
  card: NinjaCard,
  view: PlayerGameView,
): string | null {
  // 1. Currently resolving prompt names targets directly
  if (
    view.prompt?.kind === 'WAITING_FOR_ACTION' &&
    view.prompt.actorId === player.id &&
    view.prompt.cardKind === card.kind &&
    view.prompt.targetIds.length > 0
  ) {
    const names = view.prompt.targetIds.map(
      (id) => view.players.find((p) => p.id === id)?.name ?? id,
    );
    return names.join(' and ');
  }
  const prompt = view.prompt;
  if (
    prompt?.kind === 'WAITING_FOR_REACTION' &&
    prompt.attackerId === player.id &&
    ((view.phase === 'NIGHT_SHINOBI' && card.kind === 'SHINOBI') ||
      (view.phase === 'NIGHT_BLIND_ASSASSIN' && card.kind === 'BLIND_ASSASSIN'))
  ) {
    const target = view.players.find((p) => p.id === prompt.targetId);
    if (target) return target.name;
  }

  // 2. Scan current round's public log entries for this actor + card name
  const roundLogs: PublicLogEntry[] = view.log.filter(
    (e) => !e.isPrivate && e.round === view.roundNumber,
  );
  const pEsc = escapeRegExp(player.name);
  const cEsc = escapeRegExp(card.name);

  for (let i = roundLogs.length - 1; i >= 0; i--) {
    const t = roundLogs[i]!.text;
    if (!t.includes(player.name) || !t.includes(card.name)) continue;

    // Patterns emitted by engine (both old and prompt-09 shortened wording)
    const patterns: RegExp[] = [
      new RegExp(`^${pEsc}'s ${cEsc} (?:looks at|inspects|exposes|spares|attacks|kills) (.+?)(?:'s| \\(|:|\\.|$)`),
      new RegExp(`^${pEsc} \\(${cEsc}\\) (?:inspected|revealed|killed|stole an Honor token from|looked at) (.+?)(?:'s|!|\\.| \\(|:|$)`),
      new RegExp(`^(.+?) was killed by ${pEsc} \\(${cEsc}`),
      new RegExp(`^${pEsc}'s Shapeshifter (?:swaps|leaves) (.+?) and (.+?)\\.?$`),
      new RegExp(`^${pEsc} \\(Shapeshifter\\) (?:examined|swapped) (.+?)'s and (.+?)'s`),
    ];

    for (const rx of patterns) {
      const m = rx.exec(t);
      if (m) {
        if (m[2]) return `${m[1]!.trim()} and ${m[2].trim()}`;
        if (m[1]) return m[1].trim();
      }
    }
  }

  return null;
}

function extractPrivateNotesForTarget(
  targetId: string,
  knowledge: readonly PlayerKnowledgeEntry[],
): {
  notes: PrivateSeatNote[];
  latestHouse: HouseCard | null;
  latestHouseStale: boolean;
} {
  // Deduplicate by canonical fact key (kind + normalized value), keeping the newest entry
  const dedupMap = new Map<string, PrivateSeatNote>();
  let latestHouse: HouseCard | null = null;
  let latestHouseStale = false;

  const upsert = (note: PrivateSeatNote) => {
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
          latestHouseStale = Boolean(k.seenBeforeSwap);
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
          latestHouseStale = Boolean(k.seenBeforeSwap);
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
          latestHouseStale = Boolean(k.seenBeforeSwap);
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
          latestHouseStale = Boolean(k.seenBeforeSwapA);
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
          latestHouseStale = Boolean(k.seenBeforeSwapB);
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
          latestHouseStale = Boolean(k.seenBeforeSwap);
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
          latestHouseStale = Boolean(k.seenBeforeSwap);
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

  return { notes: Array.from(dedupMap.values()), latestHouse, latestHouseStale };
}

export function buildSeatNotes(
  player: PublicPlayerView,
  view: PlayerGameView,
  guess: SeatGuess | null,
): SeatNotesSummary {
  const {
    notes: privateNotes,
    latestHouse,
    latestHouseStale,
  } = extractPrivateNotesForTarget(player.id, view.self?.knowledge ?? []);

  const publicFacts: PublicFactItem[] = [];
  if (player.revealedHouse) {
    publicFacts.push({
      id: `house-${player.revealedHouse.id}`,
      text: `House: ${formatRichHouse(player.revealedHouse)}`,
      houseCard: player.revealedHouse,
    });
  }
  for (const c of player.playedCards) {
    const targetStr =
      c.category === 'REACTION'
        ? null
        : findPublicTargetsForPlayedCard(player, c, view);
    const label = formatCardLabel(c);
    const text =
      c.category === 'REACTION'
        ? `Showed ${c.name}`
        : targetStr
          ? `Played ${label} on ${targetStr}`
          : `Played ${label}`;
    publicFacts.push({
      id: `card-${c.id}`,
      text,
      card: c,
    });
  }
  if (!player.alive) {
    publicFacts.push({
      id: 'status-out',
      text: 'Out this round',
    });
  }

  const publicNotes = publicFacts.map((f) => f.text);

  // Eye badge for House intel ONLY (public open eye wins over private crossed eye).
  // If viewer only knows a card/token and not their House, houseIntel is null.
  const houseIntel: HouseIntelBadge | null = player.revealedHouse
    ? {
        visibility: 'public',
        houseCard: player.revealedHouse,
      }
    : latestHouse
      ? {
          visibility: 'private',
          houseCard: latestHouse,
          staleAfterSwap: latestHouseStale,
        }
      : null;

  // Build hover tooltip text for laptop seat chips (full name + private + public + guess)
  const tooltipLines: string[] = [
    `${player.name} (Seat #${player.seat + 1} · ${player.tokenCount} honor${player.alive ? '' : ' · out'})`,
  ];
  if (privateNotes.length > 0) {
    tooltipLines.push('Only you know:');
    for (const item of privateNotes) {
      tooltipLines.push(
        `• ${item.detailText}${item.staleAfterSwap ? ' (seen before a swap)' : ''} — ${item.sourceText}`,
      );
    }
  }
  if (publicFacts.length > 0) {
    tooltipLines.push('Everyone knows:');
    for (const fact of publicFacts) {
      tooltipLines.push(`• ${fact.text}`);
    }
  }
  if (guess) {
    tooltipLines.push(`Your guess: ${formatGuessLabel(guess)}`);
  }

  return {
    privateNotes,
    publicNotes,
    publicFacts,
    guess,
    hasPrivateIntel: privateNotes.length > 0,
    hasAnyNote:
      privateNotes.length > 0 || publicNotes.length > 0 || guess !== null,
    knownPrivateHouse: latestHouse,
    houseIntel,
    tooltipText: tooltipLines.join('\n'),
  };
}
