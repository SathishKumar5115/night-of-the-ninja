import type { GamePhase, NinjaCardCategory, PublicLogEntry } from '@notn/shared';

export interface ToastNotice {
  id: string;
  kind: 'KILL' | 'HONOR';
  label: string;
  text: string;
  isPrivate: boolean;
}

export type LogEventTone = 'KILL' | 'HONOR' | 'PRIVATE' | 'NEUTRAL';

/**
 * Returns true for routine system phase transitions / empty-phase announcements
 * that are hidden by default in Recent Events and the Full Log (toggleable via "Show all").
 */
export function isSystemNoiseLog(entry: PublicLogEntry): boolean {
  if (entry.isPrivate) return false;
  const t = entry.text;
  if (/^No .+? cards were revealed\.$/.test(t)) return true;
  if (/^.+? Phase begins\.$/.test(t)) return true;
  if (/^Round \d+ begins\. House cards dealt\.$/.test(t)) return true;
  if (t.startsWith('Ninja Draft (Pick ')) return true;
  if (t.startsWith('Cards passed left. Ninja Draft')) return true;
  if (t.startsWith('Ninja Draft complete')) return true;
  return false;
}

/**
 * Returns true if an entry belongs in the Dawn "Last Night" recap card:
 * kills, saves/reactions, honor gained, revealed Houses, and the viewer's private intel.
 */
export function isDawnRecapLog(entry: PublicLogEntry): boolean {
  if (entry.isPrivate) return true;
  if (isSystemNoiseLog(entry)) return false;
  const t = entry.text;
  if (
    isKillLog(entry) ||
    t.includes('revealed their House') ||
    t.includes('(Troublemaker) revealed') ||
    t.includes("'s Troublemaker exposes ") ||
    t.includes('revealed Mastermind') ||
    t.startsWith('Honor tokens awarded to:') ||
    t.includes('stole an Honor token') ||
    t.includes('swapped') ||
    t.includes('wins the round') ||
    t.includes('wins round ') ||
    t.includes('ends in a tie')
  ) {
    return true;
  }
  return false;
}

/**
 * Returns true for kill / self-kill / reflection / martyr log entries that trigger a brief kill moment card.
 */
export function isKillLog(entry: PublicLogEntry): boolean {
  const t = entry.text;
  return (
    t.includes('was killed') ||
    t.includes('killed themselves') ||
    t.includes('(Judge) killed') ||
    t.includes("'s Judge kills ") ||
    t.includes('revealed Mirror Monk!') ||
    t.includes("'s Mirror Monk turns ") ||
    t.includes('revealed Martyr!') ||
    t.includes('shows Martyr, dies')
  );
}

/**
 * Classifies a log entry's tone for seals and ink-line log marks.
 * Private entries always get PRIVATE (crossed eye + gold text) in logs/recap;
 * public Honor awards get HONOR (gold star seal); kills get KILL (crimson blade seal).
 */
export function classifyLogTone(entry: PublicLogEntry): LogEventTone {
  const t = entry.text;
  if (isKillLog(entry)) {
    return 'KILL';
  }
  if (entry.isPrivate) {
    return 'PRIVATE';
  }
  if (
    t.startsWith('You drew a ') ||
    t.startsWith('Honor tokens awarded to:') ||
    t.includes('wins the round') ||
    t.includes('wins round ') ||
    t.includes('wins the game') ||
    t.includes('win the game') ||
    t.includes('Wins!') ||
    entry.phase === 'SCORING'
  ) {
    return 'HONOR';
  }
  return 'NEUTRAL';
}

/**
 * Infers the relevant Ninja card category icon for a public neutral log line
 * (e.g. Trickster shuffle for swaps/Thief/Troublemaker, Reaction shield, Spy eye, etc.).
 */
export function inferLogCategory(entry: PublicLogEntry): NinjaCardCategory | null {
  const t = entry.text;
  if (t.includes('Mirror Monk') || t.includes('Martyr')) return 'REACTION';
  if (
    t.includes('Shapeshifter') ||
    t.includes('Grave Digger') ||
    t.includes('Troublemaker') ||
    t.includes('Spirit Merchant') ||
    t.includes('Thief') ||
    t.includes('Judge') ||
    t.includes('swapped') ||
    t.includes('swaps') ||
    t.includes('stole')
  ) {
    return 'TRICKSTER';
  }
  if (t.includes('Shinobi')) return 'SHINOBI';
  if (t.includes('Blind Assassin')) return 'BLIND_ASSASSIN';
  if (t.includes('Mystic')) return 'MYSTIC';
  if (t.includes('Spy')) return 'SPY';
  if (t.includes('Mastermind') || entry.phase === 'HOUSE_REVEAL' || entry.phase === 'SCORING') {
    return 'REVEAL';
  }
  if (entry.phase === 'NIGHT_SPY') return 'SPY';
  if (entry.phase === 'NIGHT_MYSTIC') return 'MYSTIC';
  if (entry.phase === 'NIGHT_TRICKSTER') return 'TRICKSTER';
  if (entry.phase === 'NIGHT_BLIND_ASSASSIN') return 'BLIND_ASSASSIN';
  if (entry.phase === 'NIGHT_SHINOBI') return 'SHINOBI';
  return null;
}

export function getLogGroupLabel(round: number, phase: GamePhase): string {
  const roundPrefix = round > 0 ? `Round ${round}` : 'Lobby';
  if (phase.startsWith('NIGHT_')) return `${roundPrefix} · Night`;
  if (phase === 'HOUSE_REVEAL' || phase === 'SCORING' || phase === 'GAME_OVER') {
    return `${roundPrefix} · Dawn`;
  }
  if (phase === 'DRAFT_PICK_1' || phase === 'DRAFT_PICK_2') {
    return `${roundPrefix} · Draft`;
  }
  if (phase === 'HOUSE_VIEW') {
    return `${roundPrefix} · Setup`;
  }
  return roundPrefix;
}

/**
 * Produces concise wording for the main-screen compact feed & mobile strip
 * while keeping the full descriptive sentence inside the Intel/Log drawer.
 */
export function formatCompactLog(entry: PublicLogEntry): string {
  const t = entry.text;

  // Empty phase: "No Spy cards were revealed." -> "Spy phase: no cards"
  const emptyPhase = /^No (.+?) cards were revealed\.$/.exec(t);
  if (emptyPhase) return `${emptyPhase[1]} phase: no cards`;

  // Phase begins: "Spy Phase begins." -> "Spy phase begins"
  const phaseBegin = /^(.+?) Phase begins\.$/.exec(t);
  if (phaseBegin) return `${phaseBegin[1]} phase begins`;

  // Revealed cards: "Revealed in Spy Phase: Kenji (Spy #2)." -> "Spy: Kenji (Spy #2)"
  const revealedPhase = /^Revealed in (.+?) Phase: (.+?)\.$/.exec(t);
  if (revealedPhase) return `${revealedPhase[1]}: ${revealedPhase[2]}`;

  // Private Spy result: "Spy result: Aiko is Crane 1." -> "Aiko is Crane #1"
  const spyPriv = /^Spy result: (.+?) is (.+?)\.$/.exec(t);
  if (spyPriv) return `${spyPriv[1]} is ${spyPriv[2]}`;

  // Private Mystic result: "Mystic result: Aiko is Crane 1 and holds Spy #2."
  const mysticPriv = /^Mystic result: (.+?) is (.+?) and holds (.+?)\.$/.exec(t);
  if (mysticPriv) return `${mysticPriv[1]}: ${mysticPriv[2]}, ${mysticPriv[3]}`;

  // Public Spy / Mystic inspections
  const spyPub = /^(.+?) \(Spy\) inspected (.+?)'s House\.$/.exec(t);
  if (spyPub) return `${spyPub[1]} spied on ${spyPub[2]}`;

  const mysticPub = /^(.+?) \(Mystic\) inspected (.+?)'s House and a Ninja card\.$/.exec(t);
  if (mysticPub) return `${mysticPub[1]} mysticed ${mysticPub[2]}`;

  // Public House flips
  const thiefFlip = /^(.+?) \((Thief|Judge)\) revealed their House: (.+?)\.$/.exec(t);
  if (thiefFlip) return `${thiefFlip[1]} flipped ${thiefFlip[3]} (${thiefFlip[2]})`;

  const tmFlip = /^(.+?) \(Troublemaker\) revealed (.+?)'s House: (.+?)!$/.exec(t);
  if (tmFlip) return `${tmFlip[1]} exposed ${tmFlip[2]}: ${tmFlip[3]}`;

  const mmFlip = /^(.+?) revealed Mastermind \((.+?)\)!/.exec(t);
  if (mmFlip) return `${mmFlip[1]} revealed Mastermind (${mmFlip[2]})!`;

  // Kills & reflections
  const killedBy = /^(.+?) was killed by (.+?) \((.+?)\)\.$/.exec(t);
  if (killedBy) return `${killedBy[2]} killed ${killedBy[1]} (${killedBy[3]})`;

  const judgeKill = /^(.+?) \(Judge\) killed (.+?)!/.exec(t);
  if (judgeKill) return `${judgeKill[1]} judged ${judgeKill[2]}`;

  const mirrorKill = /^(.+?) revealed Mirror Monk! (.+?) was killed instead!/.exec(t);
  if (mirrorKill) return `Mirror Monk! ${mirrorKill[2]} died`;

  const martyrKill = /^(.+?) revealed Martyr!/.exec(t);
  if (martyrKill) return `${martyrKill[1]} Martyr (+1 Honor, died)`;

  // Honor awards
  const honorAward = /^Honor tokens awarded to: (.+?)\.$/.exec(t);
  if (honorAward) return `Honor: ${honorAward[1]}`;

  const honorDraw = /^You drew a (\d)-point Honor token \(total: (\d+)\)\.$/.exec(t);
  if (honorDraw) return `Drew +${honorDraw[1]} Honor (${honorDraw[2]} pts)`;

  // Round / Draft
  const roundStart = /^Round (\d+) begins\. House cards dealt\.$/.exec(t);
  if (roundStart) return `Round ${roundStart[1]}: Houses dealt`;

  const secretHouse = /^Your secret House card is (.+?)\.$/.exec(t);
  if (secretHouse) return `Your House: ${secretHouse[1]}`;

  if (t.startsWith('Ninja Draft (Pick 1')) return 'Draft Pick 1 started';
  if (t.startsWith('Cards passed left. Ninja Draft (Pick 2')) return 'Passed left · Draft Pick 2';
  if (t.startsWith('Ninja Draft complete')) return 'Draft done · Night falls';

  return t;
}

/**
 * Classifies Honor events into queued 4-second top toasts.
 * Eliminations show ONLY as the single center Kill Moment card (never a duplicate top banner).
 */
export function classifyToastEvent(entry: PublicLogEntry): ToastNotice | null {
  const t = entry.text;

  // Honor gained (private draw or public award summary)
  if (
    t.startsWith('You drew a ') ||
    t.startsWith('Honor tokens awarded to:')
  ) {
    return {
      id: entry.id,
      kind: 'HONOR',
      label: 'Honor Gained',
      text: formatCompactLog(entry),
      isPrivate: entry.isPrivate,
    };
  }

  return null;
}
