import {
  CARD_GUIDEBOOK,
  RULES_GUIDEBOOK_PAGES,
  type NinjaCardKind,
  type PlayerGameView,
} from '@notn/shared';
import { phaseTitle } from './theme.js';

export interface PhaseHelpContent {
  title: string;
  summary: string;
  bullets: string[];
  buttonHints: Array<{ label: string; detail: string }>;
}

function getPage(id: string) {
  return RULES_GUIDEBOOK_PAGES.find((p) => p.id === id);
}

function getCard(kind: NinjaCardKind) {
  return CARD_GUIDEBOOK.find((c) => c.kind === kind);
}

/**
 * Builds concise phase-specific help directly from `packages/shared/src/guidebook.ts`
 * (never invents new rules).
 */
export function buildPhaseHelp(view: PlayerGameView): PhaseHelpContent {
  const prompt = view.prompt;
  const roundFlow = getPage('round-flow');
  const housesPage = getPage('houses-and-ronin');
  const howToPlay = getPage('how-to-play');
  const honorPage = getPage('honor-and-scoring');
  const faqPage = getPage('faq');

  if (view.phase === 'HOUSE_VIEW') {
    const houseSection = housesPage?.sections[1];
    return {
      title: phaseTitle(view.phase),
      summary:
        housesPage?.sections[0]?.body ??
        'Your House starts secret to you until an effect exposes or locks it.',
      bullets: [
        ...(housesPage?.sections[0]?.bullets?.slice(0, 2) ?? []),
        ...(houseSection?.bullets?.slice(0, 1) ?? []),
      ],
      buttonHints: [
        {
          label: 'Ready for Draft',
          detail: 'Confirms you have viewed your secret House card so the Ninja Draft can begin.',
        },
      ],
    };
  }

  if (view.phase === 'DRAFT_PICK_1' || view.phase === 'DRAFT_PICK_2') {
    const draftSection = roundFlow?.sections[0];
    return {
      title: phaseTitle(view.phase),
      summary: draftSection?.body ?? '',
      bullets: [...(draftSection?.bullets ?? [])],
      buttonHints: [
        {
          label: 'Tap a card',
          detail:
            view.phase === 'DRAFT_PICK_1'
              ? (draftSection?.bullets?.[1] ?? 'Pick 1 card to keep and pass the other 2 left.')
              : (draftSection?.bullets?.[2] ?? 'Pick 1 more to keep and discard the last face down.'),
        },
        {
          label: '? or long-press',
          detail: 'Opens the full card text, target rule, and rulings without playing or picking it.',
        },
      ],
    };
  }

  if (prompt?.kind === 'REACT_TO_KILL' || prompt?.kind === 'WAITING_FOR_REACTION') {
    const mirror = getCard('MIRROR_MONK');
    const martyr = getCard('MARTYR');
    const faqReact = faqPage?.sections[2];
    return {
      title: 'Reaction Window',
      summary: faqReact?.body ?? '',
      bullets: [
        ...(faqReact?.bullets ?? []),
        ...(howToPlay?.sections[2]?.bullets?.slice(2, 3) ?? []),
      ],
      buttonHints: [
        ...(mirror ? [{ label: mirror.name, detail: mirror.summary }] : []),
        ...(martyr ? [{ label: martyr.name, detail: martyr.summary }] : []),
        {
          label: 'Accept Fate',
          detail: 'Pass the reaction window so the attack resolves.',
        },
      ],
    };
  }

  if (
    prompt &&
    (prompt.kind === 'PICK_TARGET' ||
      prompt.kind === 'PICK_TWO_TARGETS' ||
      prompt.kind === 'DECIDE_SWAP' ||
      prompt.kind === 'GRAVE_DIGGER_PICK' ||
      prompt.kind === 'DECIDE_REVEAL' ||
      prompt.kind === 'SPIRIT_MERCHANT_PEEK' ||
      prompt.kind === 'SPIRIT_MERCHANT_SWAP' ||
      prompt.kind === 'THIEF_STEAL' ||
      prompt.kind === 'SHINOBI_DECIDE_KILL')
  ) {
    const cardKind: NinjaCardKind =
      prompt.kind === 'PICK_TARGET'
        ? prompt.cardKind
        : prompt.kind === 'PICK_TWO_TARGETS' || prompt.kind === 'DECIDE_SWAP'
          ? 'SHAPESHIFTER'
          : prompt.kind === 'GRAVE_DIGGER_PICK'
            ? 'GRAVE_DIGGER'
            : prompt.kind === 'DECIDE_REVEAL'
              ? 'TROUBLEMAKER'
              : prompt.kind === 'SPIRIT_MERCHANT_PEEK' ||
                  prompt.kind === 'SPIRIT_MERCHANT_SWAP'
                ? 'SPIRIT_MERCHANT'
                : prompt.kind === 'THIEF_STEAL'
                  ? 'THIEF'
                  : 'SHINOBI';
    const cardEntry = getCard(cardKind);
    return {
      title: cardEntry ? `${cardEntry.name} — Action` : phaseTitle(view.phase),
      summary: cardEntry?.summary ?? '',
      bullets: [
        ...(cardEntry ? [`Target: ${cardEntry.targetRule}`] : []),
        ...(cardEntry?.clarifications.slice(0, 2) ?? []),
      ],
      buttonHints: [
        {
          label: 'Pick / Confirm',
          detail: cardEntry?.printedText ?? 'Complete this card’s effect.',
        },
      ],
    };
  }

  if (view.phase === 'HOUSE_REVEAL' || view.phase === 'SCORING') {
    const winSection = honorPage?.sections[0];
    const awardSection = honorPage?.sections[1];
    return {
      title: phaseTitle(view.phase),
      summary: winSection?.body ?? '',
      bullets: [
        ...(winSection?.bullets?.slice(0, 2) ?? []),
        ...(awardSection?.bullets?.slice(0, 2) ?? []),
      ],
      buttonHints: [],
    };
  }

  // Default Night Declare / Phase Beat / Waiting
  const nightSection = roundFlow?.sections[1];
  const noTellBullets = howToPlay?.sections[2]?.bullets ?? [];
  return {
    title: phaseTitle(view.phase),
    summary: nightSection?.body ?? '',
    bullets: [
      ...(nightSection?.bullets?.slice(0, 4) ?? []),
      ...(noTellBullets[1] ? [noTellBullets[1]] : []),
    ],
    buttonHints: [
      {
        label: 'Play Selected',
        detail: 'Reveals your chosen matching card(s) to resolve in ascending number order.',
      },
      {
        label: 'Pass',
        detail:
          'Play no cards this phase (every living player gets the same prompt so nothing is leaked).',
      },
    ],
  };
}
