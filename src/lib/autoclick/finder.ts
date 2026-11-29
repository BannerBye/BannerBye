/**
 * Vindt de "weigeren"-knop in de DOM, inclusief Shadow DOMs.
 *
 * Vier-staps strategie, van hoogste naar laagste vertrouwen:
 *
 *   PASS 1 — STRICT tekst-match
 *   Loop door alle klikbare elementen in document + shadow-DOMs +
 *   same-origin iframes. Match button-tekst exact tegen REJECT_KEYWORDS.
 *   Eerste match wint. Lage false-positive risico — keywords zijn
 *   specifiek genoeg ("Alle weigeren", "Decline all", etc.). Taalafhankelijk
 *   (moet de zichtbare taal kennen).
 *
 *   PASS ATTR — taalonafhankelijke id/class/data-*-match (v0.4.4)
 *   Matcht op attributen i.p.v. zichtbare tekst — CMP's coderen hun knoppen
 *   bijna altijd in het Engels, ongeacht de gelokaliseerde zichtbare tekst.
 *   Werkt daardoor voor élke taal tegelijk, en vangt ook icon-only knoppen
 *   zonder leesbaar label. Zie isRejectAttributeHint() in keywords.ts.
 *
 *   PASS 1.5 — zin-fragment-match binnen banner-context
 *   Voor knoppen met een hele zin als label i.p.v. een los woord.
 *
 *   PASS 2 — AMBIGUOUS match met banner-context
 *   Voor sites met generieke knop-teksten ("Opslaan" / "Save" zonder
 *   context). Match alleen als de knop binnen een fixed/sticky/absolute
 *   container zit waarvan de tekst cookie-gerelateerde woorden bevat.
 *   Voorkomt dat we per ongeluk een form-Save klikken.
 *
 * Voorbeeld waar PASS 2 nodig is: MediaMarkt heeft alleen "Opslaan" +
 * "Alles accepteren". "Opslaan" slaat de default-OFF selectie op =
 * effectief weigeren, maar het woord alleen is te generiek voor PASS 1.
 *
 * Laatste redmiddel (buiten deze functie, zie translate.ts): als geen van
 * deze vier passes iets vindt, probeert de orchestrator (index.ts) ná de
 * timeout nog een on-device vertaling van de knoptekst naar het Engels.
 */

import { looksStructurallyLikeBanner } from './banner-structure.ts';
import {
  isRejectText,
  isAmbiguousRejectText,
  isStepIntoText,
  isObjectText,
  containsRejectPhrase,
  hasCookieContext,
  isRejectAttributeHint,
  isStepIntoAttributeHint,
  isSaveAttributeHint,
  looksLikeAcceptText,
  ATTRIBUTE_ACCEPT_GUARD_WORDS,
} from './keywords.ts';

/** CSS-selector voor alle plausibel-klikbare elementen. */
const CLICKABLE_SELECTOR = [
  'button',
  '[role="button"]',
  'a[href]',
  'input[type="button"]',
  'input[type="submit"]',
].join(',');

/**
 * Pseudo-knoppen (v0.4.14, 27 okt 2026 — openground.club).
 *
 * Sommige zelfgebouwde banners zetten hun acties op een kale <div> of <span>
 * met een knop-achtige class en een JS-click-handler — geen <button>, geen
 * role, geen href. openground.club ("CookieOojah"): `<div class="cookie-button
 * cookie-button--no js-cookie-select-nothing">No Thanks</div>`. Het keyword
 * "no thanks" stond al jaren in de lijst; de knop was alleen nooit een
 * kandidaat, dus de pijplijn zag als enige knoptekst "Privacy policy".
 *
 * Vangrails: alleen elementen met een knop-achtige class (`button`/`btn` als
 * los woorddeel), `onclick` of een focusbare `tabindex`; nooit een element dat
 * zelf een échte klikbare bevat (dan is het een wrapper en zit de handler op
 * het kind); en een kort label — een container met een alinea erin is geen
 * knop. De tekst-passes eisen daarna nog steeds een exacte keyword-match, dus
 * een willekeurige `.btn-group` matcht niets.
 */
const PSEUDO_BUTTON_SELECTOR = '[class*="button"],[class*="btn"],[onclick],[tabindex]';
const PSEUDO_BUTTON_CLASS_RE = /(^|[^a-z])(button|btn)([^a-z]|$)/i;
const PSEUDO_BUTTON_SKIP_TAGS = new Set([
  'BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'LABEL', 'HTML', 'BODY', 'SCRIPT', 'STYLE', 'IFRAME', 'SVG', 'PATH',
]);
const MAX_PSEUDO_BUTTON_LABEL_LENGTH = 60;

function isPseudoButton(el: HTMLElement): boolean {
  if (PSEUDO_BUTTON_SKIP_TAGS.has(el.tagName)) return false;
  if (el.matches(CLICKABLE_SELECTOR)) return false;
  const className = typeof el.className === 'string' ? el.className : '';
  const tabindex = el.getAttribute('tabindex');
  const looksLikeButton =
    PSEUDO_BUTTON_CLASS_RE.test(className) ||
    el.hasAttribute('onclick') ||
    (tabindex !== null && tabindex !== '-1');
  if (!looksLikeButton) return false;
  // Wrapper om een echte knop: de handler zit op het kind, niet hier.
  if (el.querySelector(CLICKABLE_SELECTOR)) return false;
  const text = (el.innerText || el.textContent || '').trim();
  return text.length > 0 && text.length <= MAX_PSEUDO_BUTTON_LABEL_LENGTH;
}

/** Hoeveel parents we omhoog walken om een banner-container te vinden. */
const MAX_PARENT_DEPTH = 15;

/**
 * Maximale tekstlengte voor een PASS 1.5 zin-match. Een weiger-knop met een
 * hele zin erop is lang (~80 tekens), een alinea met een reject-woord erin is
 * veel langer. Deze grens houdt PASS 1.5 op knoppen en niet op tekstblokken.
 */
const MAX_PHRASE_TEXT_LENGTH = 160;

/**
 * Maximale lengte van een label dat we van een shadow-host overnemen.
 * Een knoplabel is kort; is de host-tekst langer, dan is het waarschijnlijk
 * een container en geen knop — dan liever niets dan een verkeerde match.
 */
const MAX_HOST_LABEL_LENGTH = 60;

/**
 * Leest de zichtbare tekst van een klikbaar element.
 *
 * v0.3.5 (#168): design systems op basis van web-componenten — Just Eat's
 * PIE (lieferando.de, thuisbezorgd.nl), maar ook Lit/Stencil-gebaseerde
 * bibliotheken in het algemeen — renderen een echte <button> ín hun shadow
 * root en zetten het label via een <slot> uit de light DOM. De shadow-button
 * heeft dan lege innerText én textContent, terwijl de host (<pie-button>) de
 * zichtbare tekst draagt. Zonder deze fallback ziet de matcher een knop
 * zonder tekst, matcht geen enkel keyword, en blijft de banner staan.
 *
 * Volgorde: eigen tekst → aria-label → tekst van de dichtstbijzijnde
 * custom-element-host. We klikken bewust nog steeds op de shadow-button
 * zelf, want dáár hangt de event-handler.
 */
function readLabel(el: HTMLElement): string {
  const own = (el.innerText || el.textContent || '').trim();
  if (own) return own;

  const aria = (el.getAttribute('aria-label') || '').trim();
  if (aria) return aria;

  let root: Node = el.getRootNode();
  let depth = 0;
  while (root instanceof ShadowRoot && depth < 3) {
    const host = root.host as HTMLElement | null;
    if (!host) break;
    // Alleen custom elements (tagnaam met koppelteken) — een gewone <div>
    // als shadow-host zegt niets over een knoplabel.
    if (host.tagName.includes('-')) {
      const hostText = (host.innerText || host.textContent || '').trim();
      if (hostText && hostText.length <= MAX_HOST_LABEL_LENGTH) return hostText;
      const hostAria = (host.getAttribute('aria-label') || '').trim();
      if (hostAria) return hostAria;
    }
    root = host.getRootNode();
    depth++;
  }

  return '';
}

/**
 * Zoekt de eerste zichtbare reject-knop in de huidige DOM (incl. shadow).
 * Eerst strict pass, dan ambiguous-met-context pass.
 *
 * @param relaxContext  Als true: ambigue keywords matchen zonder container-
 *   context-check. Gebruik dit ná een step-into klik — we weten dan al dat
 *   we in cookie-flow zitten, en het detail-paneel is vaak een full-page
 *   replacement (geen fixed overlay meer).
 *
 * Snel — stopt bij eerste match. Geen banner = null in <5ms.
 */
export function findRejectButton(relaxContext = false): HTMLElement | null {
  // We verzamelen alle zichtbare clickable kandidaten één keer en gebruiken
  // de array voor alle passes. Voorkomt dat we de DOM meermaals walken.
  // `visibleEls` bevat ALLE zichtbare klikbare elementen (ook zonder
  // leesbare tekst — icon-only knoppen); `candidates` is het subset mét
  // tekst, voor de tekst-gebaseerde passes.
  const visibleEls: HTMLElement[] = [];
  const candidates: Array<{ el: HTMLElement; text: string }> = [];
  for (const el of walkClickables(document)) {
    if (!isVisible(el)) continue;
    visibleEls.push(el);
    const text = readLabel(el);
    if (text) candidates.push({ el, text });
  }

  // PASS 1: strict matches (current high-confidence behavior)
  for (const { el, text } of candidates) {
    if (isRejectText(text)) return el;
  }

  // PASS ATTR: taalonafhankelijke id/class/data-*-hints (v0.4.4).
  // CMP's coderen hun knoppen bijna altijd in het Engels, ook met een
  // gelokaliseerde zichtbare tekst (coffeeisland.gr's "Cookie Control":
  // `.ccc-reject-button` met Griekse knoptekst) — dus dit matcht voor élke
  // taal tegelijk, en vangt ook icon-only knoppen zonder leesbaar label.
  // Zie isRejectAttributeHint() in keywords.ts voor de match-logica.
  for (const el of visibleEls) {
    if (!isSafeToClick(el)) continue;
    const { tokens, raw } = readAttributeTokens(el);
    if (isRejectAttributeHint(tokens, raw)) return el;
  }

  // PASS 1.5: zin-matches ("... können Sie diese hier ablehnen.").
  // Alleen op knop-achtige elementen binnen een cookie-banner, en met een
  // lengtelimiet — zie REJECT_PHRASES in keywords.ts voor de motivatie.
  for (const { el, text } of candidates) {
    if (text.length > MAX_PHRASE_TEXT_LENGTH) continue;
    if (!containsRejectPhrase(text)) continue;
    if (!isSafeToClick(el)) continue;
    if (relaxContext || isInCookieBanner(el)) return el;
  }

  // PASS 2: ambiguous matches.
  // - Default: alleen binnen een fixed/sticky cookie-banner-container
  // - relaxContext: skip de container-check, matchen overal
  for (const { el, text } of candidates) {
    if (!isAmbiguousRejectText(text)) continue;
    if (relaxContext || isInCookieBanner(el)) return el;
  }

  // PASS SAVE-ATTR (v0.4.21): een opslaanknop herkend aan id/class/data-*
  // ("settings-save", "save-preferences"), in welke taal de tekst ook is.
  // Alleen als er in hetzelfde paneel geen enkele (niet-vergrendelde)
  // schakelaar aan staat — anders zou opslaan juist toestemming vastleggen.
  for (const el of visibleEls) {
    if (!isSafeToClick(el)) continue;
    const { tokens, raw } = readAttributeTokens(el);
    if (!isSaveAttributeHint(tokens, raw)) continue;
    const scope = panelScope(el, relaxContext);
    if (!scope) continue;
    if (readToggles(scope).on === 0) return el;
  }

  // PASS SHAPE (v0.4.21): alleen ná een step-into of bezwaarklik. Een paneel
  // met minstens één schakelaar, waarvan er geen enkele aan staat, en precies
  // één knop die niet accepteert, sluit of verder doorklikt: dat is opslaan.
  // Taalonafhankelijk; de controle achteraf (index.ts) kijkt of het werkte.
  if (relaxContext) {
    const shaped = findStructuralSaveButton(visibleEls);
    if (shaped) return shaped;
  }

  return null;
}

/**
 * v0.4.21: het paneel waar een knop in staat — de cookiebanner, anders het
 * dichtstbijzijnde dialoogvenster. Na een step-into (relax) mag het ook een
 * paneel zonder overlay zijn; dan nemen we de dichtstbijzijnde voorouder met
 * minstens één schakelaar.
 */
function panelScope(el: HTMLElement, relax: boolean): HTMLElement | null {
  const banner = findCookieBannerContainer(el);
  if (banner) return banner;
  const dialog = el.closest<HTMLElement>('[role="dialog"], dialog, [aria-modal="true"]');
  if (dialog) return dialog;
  if (!relax) return null;
  let cur: HTMLElement | null = el.parentElement;
  for (let i = 0; cur && i < 8; i++, cur = cur.parentElement) {
    if (readToggles(cur).count > 0) return cur;
  }
  return null;
}

/**
 * v0.4.21: telt de schakelaars in een paneel. "Aan" = aangevinkt én niet
 * vergrendeld; de altijd-aan-schakelaar voor noodzakelijke cookies is bijna
 * altijd disabled en telt dus niet mee. Verborgen <input>s tellen wél: veel
 * CMP's verstoppen de echte checkbox achter een gestyled label.
 */
export function readToggles(scope: ParentNode): { count: number; on: number } {
  let count = 0;
  let on = 0;
  const els = scope.querySelectorAll<HTMLElement>(
    'input[type="checkbox"], [role="switch"], [role="checkbox"]',
  );
  for (const el of Array.from(els)) {
    count++;
    const checked =
      (el instanceof HTMLInputElement && el.checked) ||
      el.getAttribute('aria-checked') === 'true';
    const locked =
      (el instanceof HTMLInputElement && el.disabled) ||
      el.getAttribute('aria-disabled') === 'true';
    if (checked && !locked) on++;
  }
  return { count, on };
}

const CLOSE_ATTR_RE = /(^|[\s_-])(close|dismiss)([\s_-]|$)/i;
const CLOSE_GLYPH_RE = /^[×✕✖╳xX]$/;

function isToggleLike(el: HTMLElement): boolean {
  const role = el.getAttribute('role');
  if (role === 'switch' || role === 'checkbox' || role === 'tab') return true;
  if (el instanceof HTMLInputElement && (el.type === 'checkbox' || el.type === 'radio')) return true;
  if (el.querySelector('input[type="checkbox"], [role="switch"]')) return true;
  // Uitklapknoppen voor een categorie ("Analytics ▾") zijn geen opslaanknop.
  if (el.hasAttribute('aria-expanded')) return true;
  return false;
}

/**
 * v0.4.21 — vormherkenning: zie PASS SHAPE in findRejectButton().
 * Groepeert zichtbare, veilige knoppen per paneel en geeft de enige
 * overgebleven kandidaat terug als dat paneel aan de voorwaarden voldoet.
 */
function findStructuralSaveButton(visibleEls: HTMLElement[]): HTMLElement | null {
  const byScope = new Map<HTMLElement, HTMLElement[]>();
  for (const el of visibleEls) {
    if (!isSafeToClick(el)) continue;
    if (isToggleLike(el)) continue;
    const scope = panelScope(el, true);
    if (!scope) continue;
    const list = byScope.get(scope) ?? [];
    list.push(el);
    byScope.set(scope, list);
  }
  for (const [scope, els] of byScope) {
    const t = readToggles(scope);
    if (t.count === 0 || t.on > 0) continue;
    const remaining = els.filter((el) => {
      const text = readLabel(el);
      const { tokens, raw } = readAttributeTokens(el);
      if (text && looksLikeAcceptText(text)) return false;
      if (tokens.some((tok) => ATTRIBUTE_ACCEPT_GUARD_WORDS.includes(tok) && tok !== 'consent')) return false;
      if (CLOSE_GLYPH_RE.test(text) || CLOSE_ATTR_RE.test(raw) || CLOSE_ATTR_RE.test(el.getAttribute('aria-label') ?? '')) return false;
      if (!text) return false; // icoonknoppen: te onzeker om blind te klikken
      if (text.length > 40) return false;
      if (isStepIntoText(text) || isStepIntoAttributeHint(tokens, raw)) return false;
      return true;
    });
    if (remaining.length === 1) return remaining[0] ?? null;
  }
  return null;
}

/**
 * Verzamelt alle zichtbare klikbare elementen mét leesbare tekst — zelfde
 * DOM-walk als `findRejectButton()`'s tekst-candidates, maar als losse
 * export zodat andere modules (translate.ts) 'm kunnen hergebruiken zonder
 * de walk-logica te dupliceren.
 */
export function collectVisibleTextCandidates(): Array<{ el: HTMLElement; text: string }> {
  const candidates: Array<{ el: HTMLElement; text: string }> = [];
  for (const el of walkClickables(document)) {
    if (!isVisible(el)) continue;
    const text = readLabel(el);
    if (text) candidates.push({ el, text });
  }
  return candidates;
}

/**
 * Attributen die we naast id/class doorzoeken op taalonafhankelijke hints.
 * Gangbare test-/CMP-attributen bij verschillende design systems.
 */
const ATTRIBUTE_HINT_SOURCES = [
  'data-testid',
  'data-test',
  'data-cy',
  'data-qa',
  'data-action',
  'data-role',
  'data-purpose',
  'data-type',
  'data-cookieconsent',
  'data-consent',
  // v0.4.21: Wix zet alles in data-hook (consent-banner-settings-button).
  'data-hook',
  'data-test-id',
  'data-automation-id',
  'data-tid',
  'data-name',
];

/**
 * Verzamelt id/class/relevante data-*-attributen van een element, en
 * splitst ze op kebab-case/camelCase/snake_case-grenzen tot losse lowercase
 * tokens — plus de ruwe samengevoegde lowercase-string voor de
 * compact-hint-substring-check. Taalonafhankelijke tegenhanger van
 * readLabel(): CMP's coderen hun knoppen bijna altijd in het Engels, ook
 * bij gelokaliseerde zichtbare tekst (zie isRejectAttributeHint()).
 */
function readAttributeTokens(el: HTMLElement): { tokens: string[]; raw: string } {
  const parts: string[] = [];
  if (el.id) parts.push(el.id);
  // SVG-elementen hebben className als SVGAnimatedString, geen string —
  // die negeren we hier (SVG's zijn zelden de klikbare banner-knop zelf).
  const className = typeof el.className === 'string' ? el.className : '';
  if (className) parts.push(className);
  for (const attr of ATTRIBUTE_HINT_SOURCES) {
    const val = el.getAttribute(attr);
    if (val) parts.push(val);
  }

  const combined = parts.join(' ');
  const raw = combined.toLowerCase();

  const tokens = combined
    // camelCase-grenzen eerst markeren (vóór lowercase, anders verdwijnt
    // het hoofdletter-signaal dat de grens aangeeft).
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    // kebab-case/snake_case/overige scheidingstekens → spatie
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);

  return { tokens, raw };
}

/**
 * Vangrail voor PASS ATTR en PASS 1.5: alleen klikken op elementen die écht
 * een knop zijn. Een zin als "Cookies kun je hier weigeren", of een element
 * met een reject-achtige class, kan op sommige sites een gewone link naar
 * de cookie-instellingenpagina zijn. Die klikken zou de gebruiker
 * wegnavigeren van de pagina waar hij is — erger dan een banner laten staan.
 * Anchors mogen dus alleen als ze nergens heen gaan (`#`, leeg, javascript:).
 */
function isSafeToClick(el: HTMLElement): boolean {
  const tag = el.tagName;

  // Anchors eerst, vóór de role-check: een `<a role="button" href="/settings">`
  // is nog steeds een link die wegnavigeert. Vóór v0.4.7 won de role-check,
  // waardoor zo'n element alsnog door de vangrail glipte.
  if (tag === 'A') {
    const href = (el.getAttribute('href') ?? '').trim();
    return href === '' || href === '#' || href.toLowerCase().startsWith('javascript:');
  }

  if (tag === 'BUTTON') return true;
  if (tag === 'INPUT') return true;
  if (el.getAttribute('role') === 'button') return true;
  // Pseudo-knop zonder href kan nergens heen navigeren (v0.4.14).
  if (isPseudoButton(el)) return true;

  return false;
}

/**
 * Zoekt een step-into knop ("Meer opties", "Manage settings", etc.) —
 * leidt naar een tweede-stap-paneel waar gebruiker normaal expliciete
 * keuzes maakt. Alleen returnen als de knop binnen een cookie-banner zit,
 * anders matched 'ie op willekeurige "Settings"/"Voorkeuren"-links elders.
 *
 * Wordt door de orchestrator alleen aangeroepen als findRejectButton
 * niets vond — dus dit is laatste fallback voor dark-pattern-sites
 * (fok.nl, sommige news-sites) waar reject-actie verstopt zit.
 *
 * v0.4.7 — `isSafeToClick` erbij, en dat is geen detail. Een step-into-knop
 * van een CMP opent een paneel ín de pagina; het is nooit een link naar een
 * andere URL. Zonder die vangrail klikte deze pass op duckduckgo.com in het
 * Duits de gewone menulink `<a href="/settings">Einstellungen</a>` aan:
 * "einstellungen" staat als los woord in STEP_INTO_KEYWORDS, en DDG's
 * zijmenu is een absoluut gepositioneerde container waarvan de tekst over
 * cookie-pop-ups gaat — dus `isInCookieBanner` zei ja. Elke paginalading
 * klikte de link opnieuw: zeventien navigaties per seconde, alleen te
 * stoppen door het tabblad te forceren. De vangrail bestond al (zie
 * `isSafeToClick` hierboven, geschreven voor exact dit risico) maar werd
 * hier niet toegepast.
 */
export function findStepIntoButton(): HTMLElement | null {
  for (const el of walkClickables(document)) {
    if (!isVisible(el)) continue;
    if (!isSafeToClick(el)) continue;
    const text = readLabel(el);
    if (!text) continue;
    if (isStepIntoText(text) && isInCookieBanner(el)) return el;
  }
  // v0.4.21: dezelfde knop, maar herkend aan id/class/data-* in plaats van
  // aan de tekst — werkt in elke taal (Wix: data-hook="…-settings-button").
  for (const el of walkClickables(document)) {
    if (!isVisible(el)) continue;
    if (!isSafeToClick(el)) continue;
    const { tokens, raw } = readAttributeTokens(el);
    if (isStepIntoAttributeHint(tokens, raw) && isInCookieBanner(el)) return el;
  }
  return null;
}

/**
 * v0.4.19 — bezwaarlaag: vind een "Object all"/"Bezwaar maken"-knop binnen
 * een cookie-banner. Zelfde vangrails als step-into (zichtbaar, veilig om te
 * klikken, cookie-context).
 */
export function findObjectButton(): HTMLElement | null {
  for (const el of walkClickables(document)) {
    if (!isVisible(el)) continue;
    if (!isSafeToClick(el)) continue;
    const text = readLabel(el);
    if (!text) continue;
    if (isObjectText(text) && isInCookieBanner(el)) return el;
  }
  return null;
}

/**
 * Lazy generator die alle klikbare elementen yields uit de hele
 * document-tree, inclusief Shadow DOMs en same-origin iframes.
 */
function* walkClickables(root: Document | ShadowRoot): Generator<HTMLElement> {
  for (const el of root.querySelectorAll<HTMLElement>(CLICKABLE_SELECTOR)) {
    yield el;
  }

  // Pseudo-knoppen (div/span met knop-class + click-handler), zie boven.
  for (const el of root.querySelectorAll<HTMLElement>(PSEUDO_BUTTON_SELECTOR)) {
    if (isPseudoButton(el)) yield el;
  }

  for (const host of root.querySelectorAll<HTMLElement>('*')) {
    if (host.shadowRoot) {
      yield* walkClickables(host.shadowRoot);
    }
  }

  if (root === document) {
    for (const frame of document.querySelectorAll<HTMLIFrameElement>('iframe')) {
      try {
        const frameDoc = frame.contentDocument;
        if (frameDoc) {
          yield* walkClickables(frameDoc);
        }
      } catch {
        // Cross-origin frame — geen toegang.
      }
    }
  }
}

/**
 * Returns true als het element zich binnen een cookie-banner bevindt.
 *
 * Heuristiek: walk omhoog door parents tot we een element vinden met
 *   - position: fixed | sticky | absolute (banners zijn typisch overlays)
 *   - en wiens textContent een cookie-context-woord bevat
 *
 * Dit is conservatief — voorkomt dat we een random "Save"-knop op een
 * formulier klikken alleen omdat de pagina-footer "cookies" zegt.
 */
export function isInCookieBanner(el: HTMLElement): boolean {
  return findCookieBannerContainer(el) !== null;
}

/**
 * v0.4.17: dezelfde walk als isInCookieBanner(), maar geeft de gevonden
 * banner-container terug. De melding-snapshot (snapshot.ts) gebruikt 'm om
 * de bannertekst mee te sturen zodat de pijplijn weet wat de melder zag.
 */
export function findCookieBannerContainer(el: HTMLElement): HTMLElement | null {
  let current: HTMLElement | null = el;
  let depth = 0;

  while (current && depth < MAX_PARENT_DEPTH) {
    const style = window.getComputedStyle(current);
    const isOverlay =
      style.position === 'fixed' ||
      style.position === 'sticky' ||
      style.position === 'absolute';

    if (isOverlay) {
      const text = current.innerText || current.textContent || '';
      // Container moet niet té klein zijn (excludes tooltips etc.) en
      // niet té groot (excludes <body> dat toevallig "cookie" bevat).
      const rect = current.getBoundingClientRect();
      const reasonablySized =
        rect.width >= 200 &&
        rect.height >= 80 &&
        rect.width <= window.innerWidth * 1.1;

      // v0.4.8 (bouwpunt 7): tekst over cookies is niet genoeg — het
      // zijmenu van duckduckgo.com (de) praat ook over cookies. Eis daarnaast
      // minstens twee structurele bannerkenmerken (zie banner-structure.ts).
      if (reasonablySized && hasCookieContext(text) && looksStructurallyLikeBanner(current)) {
        return current;
      }
    }

    // Walk ook door shadow-host-grenzen heen — als we in een shadow
    // root zijn, ga naar de host element van die root.
    const parentEl: HTMLElement | null = current.parentElement;
    if (!parentEl) {
      const root = current.getRootNode();
      if (root instanceof ShadowRoot) {
        current = root.host as HTMLElement;
      } else {
        current = null;
      }
    } else {
      current = parentEl;
    }
    depth++;
  }

  return null;
}

/**
 * Checkt of een element daadwerkelijk zichtbaar is voor de gebruiker.
 */
function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;

  const style = window.getComputedStyle(el);
  if (style.display === 'none') return false;
  if (style.visibility === 'hidden') return false;
  if (style.opacity === '0') return false;

  return true;
}
