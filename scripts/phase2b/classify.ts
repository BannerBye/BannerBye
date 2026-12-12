/**
 * Phase 2B/2C — classificatie (incl. accept-only / step-into, #69-73).
 *
 * Draait in Node en hergebruikt de ÉCHTE keyword-logica van de extensie
 * (normalize / isRejectText / isStepIntoText / …). Zo stelt de analyzer alleen
 * keywords voor die de extensie nu nog niet matcht, met dezelfde normalisatie.
 *
 * Twee-staps consent (dark patterns, "Customize / Accept All"): als er geen
 * directe weiger-knop is maar wél een step-into knop, geeft classify()
 * category `needs_step_into` + de knop-tekst terug. analyze.ts klikt die in
 * Playwright, en classifyStepPanel() beoordeelt daarna het geopende paneel.
 *
 * Roep eerst setRemoteKeywords(huidige rules.json) aan in de main.
 */

import {
  normalize,
  isRejectText,
  isAmbiguousRejectText,
  isStepIntoText,
  containsRejectPhrase,
} from '../../src/lib/autoclick/keywords.ts';
import type { DetectionResult } from './detect.ts';
import { PAY_WALL_WORDS, WALL_CONSENT_WORDS } from '../../src/lib/autoclick/consent-wall.ts';

export type Category =
  | 'custom_unmatched'
  | 'needs_step_into'
  | 'step_into'
  | 'tcf_or_cmp'
  | 'accept_only'
  | 'no_banner'
  | 'cmp_iframe_unreachable'
  | 'possible_language_gap'
  | 'consent_or_pay_wall'
  | 'unknown';

/** Doellijst in rules.json waar een voorgesteld keyword heen gaat. */
export type KeywordList = 'reject' | 'ambiguous' | 'stepInto';

export interface KeywordProposal {
  keyword: string;
  list: KeywordList;
}

export interface Classification {
  category: Category;
  proposals: KeywordProposal[];
  reason: string;
  cmps: string[];
  /** Alleen bij needs_step_into: de knop-tekst die analyze.ts moet klikken. */
  stepIntoButtonText?: string;
}

/** Weiger-indicatoren (substring op genormaliseerde tekst). Bewust krap. */
const REJECT_INDICATORS = [
  'reject', 'decline', 'deny', 'refuse', 'do not accept', "don't accept",
  'necessary only', 'only necessary', 'essential only', 'only essential',
  'continue without', 'weiger', 'afwijz', 'alleen noodzakelijk',
  'alleen essentie', 'ablehn', 'nur notwendige', 'notwendige nur',
  'refuser', 'tout refuser', 'rechaz', 'rifiut', 'solo necessari',
];

const ACCEPT_INDICATORS = [
  'accept', 'agree', 'allow all', 'akkoord', 'accepteer', 'alles toestaan',
  'zustimmen', 'akzeptier', 'accepter', 'tout accepter', 'aceptar',
  'accetta', 'got it', 'i agree',
];

/** Step-into indicatoren: knoppen die naar een detail-paneel leiden. */
const STEP_INTO_INDICATORS = [
  'customize', 'customise', 'manage', 'more options', 'more choices',
  'options', 'preferences', 'settings', 'purposes', 'show details',
  // v0.4.17: breder — 'choices' (Adjust cookie choices), 'adjust', 'configure',
  // 'details' (openground.club: DETAILS), 'configurar', 'ajustes', 'anpassen'.
  'choices', 'adjust', 'configure', 'details', 'configurar', 'ajustes', 'anpassen',
  'meer opties', 'instellingen', 'opties', 'aanpassen', 'beheren',
  'voorkeuren', 'personali', 'einstellungen', 'optionen', 'mehr optionen',
  'paramètres', 'personnaliser', 'gérer', 'impostazioni', 'più opzioni',
];

/** Save/confirm-stijl knoppen (post-step-into, ambigu). */
const SAVE_INDICATORS = [
  'save', 'opslaan', 'confirm', 'bevestig', 'speichern', 'enregistrer',
  'guardar', 'salva', 'my choices', 'my selection', 'my preferences',
  'keuzes', 'selectie', 'voorkeuren', 'auswahl', 'mes choix',
];

/**
 * v0.4.19 (freeletics.com, nov 2026): "Nur notwendige Cookies akzeptieren"
 * bevat een accept-woord, maar beperkt de instemming tot noodzakelijke
 * cookies — dat ís de weigerknop. Zonder deze lijst viel zo'n knop onder
 * de accept-heuristiek en kreeg de melder ten onrechte "accept-only".
 * Alleen beperkende formuleringen: "only/nur/alleen … necessary/essential".
 */
const RESTRICTED_ACCEPT_INDICATORS = [
  'only necessary', 'necessary only', 'only essential', 'essential only',
  'only required', 'required only', 'only strictly necessary',
  'accept necessary', 'accept essential', 'accept required',
  'nur notwendige', 'nur erforderliche', 'nur essenzielle', 'nur essentielle',
  'nur technisch notwendige', 'notwendige cookies akzeptieren',
  'alleen noodzakelijk', 'alleen essentie', 'alleen functionele',
  'uniquement les cookies n', 'seulement les cookies n', 'cookies nécessaires uniquement',
  'solo necesarias', 'solo las necesarias', 'solo cookies necesarias', 'solo esenciales',
  'solo necessari', 'solo tecnici', 'solo i necessari',
];

const PRIVACY_LINK_RE =
  /privacy|datenschutz|privacidad|confidentialit|riservatezza|privacybeleid|policy|richtlinie|beleid|impressum|imprint|mentions l|terms|voorwaarden|nutzungsbedingungen/;

function hasAny(haystack: string, needles: string[]): boolean {
  return needles.some((n) => haystack.includes(n));
}

/** Eerste-fase classificatie op de banner zelf. */
export function classify(d: DetectionResult): Classification {
  const cmps = d.cmps;

  if (!d.bannerVisible) {
    // heise.de-incident (#204, 2026-09-06): een CMP-signature (bv. Sourcepoint's
    // `sp_message_container`) kan aanwezig zijn terwijl de banner-tekst toch
    // leeg blijft, omdat de daadwerkelijke UI in een (cross-origin) iframe
    // rendert die deze in-page detector niet inspecteert. Dat is geen "geen
    // banner" — het is een blinde vlek van de scanner. Nooit "vals positief"
    // claimen als er wél een CMP-signature is; dat weersprak een échte melding.
    if (cmps.length > 0) {
      return {
        category: 'cmp_iframe_unreachable',
        proposals: [],
        reason:
          `CMP gedetecteerd (${cmps.join(', ')}) maar de banner-inhoud is niet ` +
          `leesbaar in het hoofddocument — vermoedelijk rendert de UI in een ` +
          `(cross-origin) iframe die deze scanner niet inspecteert (page.frames() ` +
          `ontbreekt hier nog). Dit is GEEN bevestiging dat de banner weg is; ` +
          `vereist handmatige review, niet auto-apply.`,
        cmps,
      };
    }
    return {
      category: 'no_banner',
      proposals: [],
      reason:
        'Geen zichtbare consent-banner gevonden — waarschijnlijk al opgelost of niet reproduceerbaar.',
      cmps,
    };
  }

  // v0.4.18 (chefkoch.de, 10 nov 2026): consent-or-pay-muur herkennen met
  // dezelfde woordenlijsten als de extensie (consent-wall.ts). Tot nu toe
  // zag de pijplijn een muur alleen als de trace van de melder 'wall' zei;
  // zonder trace klikte hij "Einstellungen" open en meldde "weiger-knop
  // herkend — mogelijk timing". Een muur is geen bug en krijgt geen keyword.
  {
    const texts = d.candidates.map((c) => normalize(c.text)).filter((t) => t && t.length <= 80);
    const hasPay = texts.some((t) => PAY_WALL_WORDS.some((w) => t.includes(w)));
    const hasConsent = texts.some((t) => WALL_CONSENT_WORDS.some((w) => t.includes(w)));
    const hasReject = texts.some((t) => isRejectText(t));
    if (hasPay && hasConsent && !hasReject) {
      return {
        category: 'consent_or_pay_wall',
        proposals: [],
        reason:
          'Toestemmen-of-betalen-muur: een toestem-knop en een abonnement-knop, geen gratis weigerknop. ' +
          'BannerBye laat zo\'n muur bewust staan (issue #6) — geen keyword voorstellen.',
        cmps,
      };
    }
  }

  const rejectProposals: KeywordProposal[] = [];
  let hasMatchedReject = false;
  let hasAcceptOnly = false;
  let stepIntoButtonText: string | undefined;
  // v0.4.17: knoppen die geen accept, geen reject en geen bekend step-into-
  // woord hebben. Staat er precies één naast een accept-knop, dan is dat
  // vrijwel altijd de instellingen-knop met een onbekend label — analyze.ts
  // klikt 'm (headless) of laat Claude 'm beoordelen (snapshot).
  const otherButtons: string[] = [];

  for (const c of d.candidates) {
    const norm = normalize(c.text);
    if (!norm) continue;
    if (isRejectText(c.text) || isAmbiguousRejectText(c.text)) {
      hasMatchedReject = true;
      continue;
    }
    // Zin-knoppen ("... können Sie diese hier ablehnen.") bevatten vaak óók
    // een accept-woord ("akzeptieren") en zouden hieronder als accept worden
    // weggefilterd. De gecureerde REJECT_PHRASES uit de extensie zijn
    // eenduidig weiger-formuleringen — die winnen van de accept-heuristiek.
    if (containsRejectPhrase(c.text)) {
      rejectProposals.push({ keyword: norm, list: 'reject' });
      continue;
    }
    const looksReject = hasAny(norm, REJECT_INDICATORS);
    const looksAccept = hasAny(norm, ACCEPT_INDICATORS);
    const restrictedAccept = looksAccept && hasAny(norm, RESTRICTED_ACCEPT_INDICATORS);
    if ((looksReject && !looksAccept) || restrictedAccept) {
      rejectProposals.push({ keyword: norm, list: 'reject' });
      continue;
    }
    if (looksAccept) hasAcceptOnly = true;
    // Onthoud een step-into kandidaat (niet-accept) voor fase 2.
    if (!stepIntoButtonText && !looksAccept) {
      if (isStepIntoText(c.text) || hasAny(norm, STEP_INTO_INDICATORS)) {
        stepIntoButtonText = c.text;
      } else if (
        norm.length <= 40 &&
        !/^(ok|okay|close|sluiten|schließen|fermer|cerrar|chiudi|×|x)$/.test(norm) &&
        // v3 (nov 2026): een link naar het privacybeleid is geen instellingen-
        // knop. sentisight.ai ("Privacy policy" + "Accept all") werd zo als
        // step-into geklikt en kwam via het lege "paneel" pas bij accept-only.
        !PRIVACY_LINK_RE.test(norm)
      ) {
        otherButtons.push(c.text);
      }
    }
  }
  if (!stepIntoButtonText && hasAcceptOnly && otherButtons.length === 1 && rejectProposals.length === 0) {
    stepIntoButtonText = otherButtons[0];
  }

  // Directe weiger-knop met onbekende tekst → meteen voorstellen.
  if (rejectProposals.length > 0) {
    return {
      category: 'custom_unmatched',
      proposals: dedupe(rejectProposals),
      reason:
        'Zichtbare custom-consent-banner met een weiger-knop die nog niet in de keyword-lijst staat.',
      cmps,
    };
  }

  // Geen directe reject, maar wél een step-into knop → fase 2 (analyze.ts klikt).
  if (stepIntoButtonText) {
    return {
      category: 'needs_step_into',
      proposals: [],
      reason: `Geen directe weiger-knop; step-into knop "${stepIntoButtonText}" gevonden — paneel wordt geopend om binnenin te zoeken.`,
      cmps,
      stepIntoButtonText,
    };
  }

  // Dec 2026 (botland.com.pl, CookieScript in het Pools): een herkende CMP
  // drukte hier de taalgat-stap weg. Knoppen die NIETS herkenbaars hebben
  // (geen keyword, geen indicator, geen accept) wijzen op een taal die we
  // missen — ook als er een CMP draait. Eerst de taalgat-generator, de
  // CMP-naam gaat als context mee.
  if (!hasMatchedReject && !hasAcceptOnly && d.candidates.length > 0 && (d.hasTcf || cmps.length > 0)) {
    return {
      category: 'possible_language_gap',
      proposals: [],
      reason:
        `Banner van ${cmps.length ? cmps.join(', ') : 'een TCF-CMP'} met ${d.candidates.length} knop(pen), ` +
        `maar geen enkele knop matcht een bekend keyword of indicatorwoord — vermoedelijk een taal die nog niet gedekt is. ` +
        `Kandidaat voor Claude-taalherkenning.`,
      cmps,
    };
  }

  if (d.hasTcf || cmps.length > 0) {
    return {
      category: 'tcf_or_cmp',
      proposals: [],
      reason: `TCF/CMP gedetecteerd (${d.hasTcf ? 'TCF' : ''}${
        cmps.length ? ' ' + cmps.join(', ') : ''
      }) maar banner bleef zichtbaar — vermoedelijk een dialect dat onze TCF/CMP-laag mist. Handmatige review.`,
      cmps,
    };
  }
  if (hasMatchedReject) {
    return {
      category: 'unknown',
      proposals: [],
      reason:
        'Banner zichtbaar met een knop die we wél zouden matchen — mogelijk timing/iframe. Handmatige review.',
      cmps,
    };
  }
  if (hasAcceptOnly) {
    return {
      category: 'accept_only',
      proposals: [],
      reason:
        'Banner lijkt alleen accepteer-knoppen te hebben, geen weiger-optie en geen step-into. Echt accept-only — niet oplosbaar via klikken.',
      cmps,
    };
  }

  // v0.4.4: hier komen we alleen als er kandidaat-knoppen zijn (d.bannerVisible
  // is true en er was geen vroege return), maar GEEN ENKELE ervan matcht ook
  // maar iets — niet de bekende keywords, niet een van de Latijns-schrift
  // REJECT/ACCEPT/STEP_INTO-indicators hierboven. Dat is exact het
  // coffeeisland.gr-patroon van sep 2026: een taal die nog nergens gedekt is.
  // Aparte categorie i.p.v. de generieke 'unknown', zodat analyze.ts hier
  // gericht Claude kan vragen de taal te herkennen en kandidaat-keywords voor
  // te stellen — in plaats van te wachten tot een mens het toevallig meldt.
  if (d.candidates.length > 0) {
    return {
      category: 'possible_language_gap',
      proposals: [],
      reason:
        `Banner zichtbaar met ${d.candidates.length} knop(pen)${
          d.weakSignal ? ' (via het zwakke vormsignaal — nog te bevestigen dat dit een cookie-banner is)' : ''
        }, maar geen enkele knop matcht een bekend keyword of een Latijns-schrift ` +
        `indicatorwoord — vermoedelijk een taal die nog niet gedekt is. Kandidaat voor Claude-taalherkenning.`,
      cmps,
    };
  }

  return {
    category: 'unknown',
    proposals: [],
    reason: 'Banner zichtbaar maar geen bruikbare knop-kandidaat herkend. Handmatige review.',
    cmps,
  };
}

/**
 * Tweede-fase classificatie op het geopende detail-paneel (na step-into klik).
 * Zoekt de weiger/save-knop binnenin en stelt keywords voor. Als de step-into
 * knop zelf nog niet gematcht was, wordt die óók voorgesteld (list: stepInto)
 * zodat de extensie het paneel voortaan kan openen.
 */
export function classifyStepPanel(
  d: DetectionResult,
  stepIntoButtonText: string,
  cmps: string[],
): Classification {
  const proposals: KeywordProposal[] = [];
  let hasMatchedReject = false;

  for (const c of d.candidates) {
    const norm = normalize(c.text);
    if (!norm) continue;
    if (isRejectText(c.text) || isAmbiguousRejectText(c.text)) {
      hasMatchedReject = true;
      continue;
    }
    // Zin-knoppen: zie classify() — reject-frase wint van accept-heuristiek.
    if (containsRejectPhrase(c.text)) {
      proposals.push({ keyword: norm, list: 'reject' });
      continue;
    }
    const looksAccept = hasAny(norm, ACCEPT_INDICATORS);
    if (looksAccept && hasAny(norm, RESTRICTED_ACCEPT_INDICATORS)) {
      proposals.push({ keyword: norm, list: 'reject' });
      continue;
    }
    if (looksAccept) continue;
    if (hasAny(norm, REJECT_INDICATORS)) {
      proposals.push({ keyword: norm, list: 'reject' });
    } else if (hasAny(norm, SAVE_INDICATORS)) {
      proposals.push({ keyword: norm, list: 'ambiguous' });
    }
  }

  const stepIntoUnmatched = !isStepIntoText(stepIntoButtonText);
  const usefulPanel = proposals.length > 0 || hasMatchedReject;

  // Als het paneel bruikbaar is maar de step-into knop nog niet gematcht was,
  // is DAT de ontbrekende schakel — stel de step-into knop voor.
  if (stepIntoUnmatched && usefulPanel) {
    const s = normalize(stepIntoButtonText);
    if (s) proposals.unshift({ keyword: s, list: 'stepInto' });
  }

  if (proposals.length > 0) {
    return {
      category: 'step_into',
      proposals: dedupe(proposals),
      reason: `Step-into paneel (via "${stepIntoButtonText}") bevat een weiger/save-knop die nog niet gedekt was.`,
      cmps,
    };
  }

  // v3 (nov 2026): nooit accept_only na een step-into. Een instellingen-
  // knop ís een route naar weigeren; vinden we in dat paneel niets, dan
  // missen wíj iets (toggles, onbekend label) en niet de site. rt.pornhub.com
  // werd zo op 1 nov ten onrechte als accept-only gesloten.
  return {
    category: 'unknown',
    proposals: [],
    reason: hasMatchedReject
      ? `Step-into paneel geopend; weiger-knop wél herkend — mogelijk timing. Handmatige review.`
      : `Step-into paneel (via "${stepIntoButtonText}") geopend maar geen weiger/save-knop herkend — mogelijk toggles of een onbekend label. Handmatige review.`,
    cmps,
  };
}

function dedupe(proposals: KeywordProposal[]): KeywordProposal[] {
  const seen = new Set<string>();
  const out: KeywordProposal[] = [];
  for (const p of proposals) {
    const key = `${p.list}:${p.keyword}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(p);
  }
  return out;
}
