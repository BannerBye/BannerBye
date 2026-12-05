/**
 * Pijplijn v4, stap 1 (5 dec 2026) — zelf afronden wat nu bij Robin belandt.
 *
 * WAAROM
 * Na v3 kwam elke melding waarbij de pijplijn niet zeker was als
 * "jouw blik nodig" bij Robin. Hij legde die mail dan aan Claude voor, en
 * die deed telkens hetzelfde handwerk: de banner verder openklikken, kijken
 * of er ergens een gratis weigerroute zit, en anders het ticket sluiten met
 * een vaste uitleg. Voorbeelden uit nov/dec 2026: de.pons.com (gemaskeerd pad
 * gaf een 404, daarachter een betaalmuur), ilfattoquotidiano.it en play3.de
 * (betaalmuur, "Scopri di più" moest open), newtab (geen website).
 *
 * WAT DIT BESTAND DOET
 *   1. isNotAWebsite(): meldingen van een browserpagina (newtab, extensions,
 *      een hostnaam zonder punt) sluiten zonder bezoek.
 *   2. resolveMaskedPath(): de extensie vervangt tokenachtige padsegmenten
 *      door '*'. Bij een percent-encoded segment (/%C3%BCbersetzung/) ging dat
 *      mis en bezocht de pijplijn een pad dat niet bestaat. Hier proberen we
 *      voor elke '*' de padsegmenten die de site zelf op de homepage gebruikt.
 *   3. exploreRefuseRoutes(): opent de banner, klikt alleen knoppen die naar
 *      een instellingenpaneel of uitleg leiden (nooit accepteren of betalen)
 *      en verzamelt alle knopteksten. Vindt hij ergens een weigerknop, of een
 *      opslaan-knop naast schakelaars die uit staan, dan is er een gratis
 *      route en sluiten we niets.
 *   4. decideAutoClose(): pure beslisregel. Een betaalmuur of accept-only
 *      banner gaat alleen dicht als de verkenning volledig is gelukt, er nergens
 *      een route was, én de onafhankelijke tweede controle (Claude) met de
 *      volledige knoplijst ook 'none' zegt. Twijfel sluit nooit.
 *
 * Getest in test/autoresolve.test.ts.
 */

import type { Browser } from 'playwright';
import {
  isRejectText,
  containsRejectPhrase,
  isObjectText,
  isAmbiguousRejectText,
  isStepIntoText,
  normalize,
} from '../../src/lib/autoclick/keywords.ts';

// ---------------------------------------------------------------------------
// 1. Geen website
// ---------------------------------------------------------------------------

const BROWSER_PAGE_NAMES = new Set([
  'newtab', 'new-tab-page', 'extensions', 'settings', 'history', 'downloads',
  'bookmarks', 'about', 'blank', 'start', 'startpage', 'home', 'flags',
  'version', 'welcome', 'apps', 'favorites', 'speeddial',
]);

/** True als de 'hostname' geen echte website is, maar een browserpagina. */
export function isNotAWebsite(hostname: string): boolean {
  const h = (hostname ?? '').trim().toLowerCase();
  if (!h) return true;
  if (BROWSER_PAGE_NAMES.has(h)) return true;
  if (/^(chrome|edge|brave|opera|vivaldi|about|moz|safari)(-extension)?$/.test(h)) return true;
  // Extensie-ID's (32 letters a-p) en hostnamen zonder punt.
  if (/^[a-p]{32}$/.test(h)) return true;
  if (!h.includes('.')) return true;
  return false;
}

export const NOTE_NOT_A_WEBSITE =
  "This was reported from a browser page, not a website. There is no cookie banner there.";

export const NOTE_NOT_REPRODUCED =
  'We visited this site several times on different devices and saw no cookie banner. If it still appears, please report it again.';

// ---------------------------------------------------------------------------
// 2. Gemaskeerd pad
// ---------------------------------------------------------------------------

/** Kandidaat-paden voor een pad met '*'-segmenten, gegeven segmenten die de site zelf gebruikt. */
export function maskedPathCandidates(path: string, knownSegments: string[], max = 12): string[] {
  if (!path.includes('*')) return [path];
  const parts = path.split('/');
  const starIdx = parts.map((p, i) => (p === '*' ? i : -1)).filter((i) => i >= 0);
  const segs = Array.from(new Set(knownSegments.filter((s) => s && s !== '*' && !s.includes('/')))).slice(0, 40);
  const out: string[] = [];
  // Alleen het eerste sterretje invullen; de rest valt weg (meestal tokens).
  const first = starIdx[0];
  for (const s of segs) {
    const copy = parts.slice();
    copy[first] = s;
    const cand = copy.filter((p, i) => !(p === '*' && i !== first)).join('/').replace(/\/{2,}/g, '/');
    if (!out.includes(cand)) out.push(cand);
    if (out.length >= max) break;
  }
  // Laatste redmiddel: het sterretje weglaten.
  const dropped = parts.filter((p) => p !== '*').join('/').replace(/\/{2,}/g, '/') || '/';
  if (!out.includes(dropped)) out.push(dropped);
  return out;
}

/**
 * Probeert een pad met '*'-segmenten te herleiden tot een pad dat bestaat.
 * Geeft het oorspronkelijke pad terug als er geen '*' in zit of niets werkt.
 */
export async function resolveMaskedPath(browser: Browser, host: string, path: string, userAgent: string): Promise<string> {
  if (!path.includes('*')) return path;
  const context = await browser.newContext({ userAgent, ignoreHTTPSErrors: false });
  try {
    const page = await context.newPage();
    let segments: string[] = [];
    try {
      const resp = await page.goto(`https://${host}/`, { waitUntil: 'domcontentloaded', timeout: 20000 });
      const finalUrl = resp?.url() ?? page.url();
      segments = (await page.evaluate((h: string) => {
        const out: string[] = [];
        for (const a of Array.from(document.querySelectorAll('a[href]'))) {
          try {
            const u = new URL((a as HTMLAnchorElement).href, location.href);
            if (u.hostname !== h) continue;
            const first = u.pathname.split('/').filter(Boolean)[0];
            if (first) out.push(first);
          } catch { /* skip */ }
        }
        return out;
      }, host)) as string[];
      try {
        const first = new URL(finalUrl).pathname.split('/').filter(Boolean)[0];
        if (first) segments.unshift(first);
      } catch { /* skip */ }
    } catch {
      return path;
    }
    // Vaakst gebruikte segmenten eerst.
    const freq = new Map<string, number>();
    for (const s of segments) freq.set(s, (freq.get(s) ?? 0) + 1);
    const ranked = [...freq.entries()].sort((a, b) => b[1] - a[1]).map(([s]) => s);
    for (const cand of maskedPathCandidates(path, ranked)) {
      try {
        const r = await page.request.get(`https://${host}${cand}`, { timeout: 10000, maxRedirects: 3 });
        if (r.status() >= 200 && r.status() < 400) return cand;
      } catch { /* volgende */ }
    }
    return path;
  } finally {
    await context.close().catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// 3. Verkennen
// ---------------------------------------------------------------------------

/**
 * Knoppen die we wél mogen openklikken om verder te kijken: instellingen,
 * meer informatie, details. Bewust geen accepteer- of betaalwoorden; die
 * worden in isUnsafeToClick() nog eens apart uitgesloten.
 */
const EXPANDER_RE =
  /\b(mehr|more|meer|plus|più|piu|más|mas|scopri|details?|detail|info(rmation|rmatie|rmazioni|rmationen)?|einstellung(en)?|settings?|instellingen|paramètres|parametres|impostazioni|ajustes|configura(r|zione|tion)?|optionen|options|opzioni|opties|préférences|preferences|preferenze|voorkeuren|präferenzen|anpassen|customi[sz]e|personnali[sz]er|personalizza|manage|beheren|gérer|gestisci|verwalten|privatsphäre|privacy)\b/i;

/** Accepteren, toestemmen, "ok": nooit klikken. Woordgrenzen voorkomen toevalstreffers. */
const ACCEPT_RE =
  /(^|[^\p{L}])(accept|akzept|accepteer|accepter|accetta|acepta|aceitar|agree|zustimm|einverstanden|akkoord|allow|erlauben|zulassen|toestaan|ok|okay|got it|verstanden|alles klar|j'accepte|d'accord)/iu;

/**
 * Betaal- en loginwoorden. Een knop hiermee klikken we nooit, en hij telt
 * mee als bewijs dat dit een betaal-of-toestemmuur is.
 */
export const PAY_RE =
  /(^|[^\p{L}])(abonn|abo(s)?($|[^\p{L}])|subscri|pur($|[^\p{L}])|werbefrei|ad-?free|sostien|sostenitor|premium|contentpass|kaufen|buy($|[^\p{L}])|pay($|[^\p{L}])|betaal|bezahl|payer|pagar($|[^\p{L}])|einloggen|anmelden|log ?in($|[^\p{L}])|sign ?in($|[^\p{L}])|inloggen|accedi|connexion|melde dich)/iu;

function hasAccept(text: string): boolean {
  return ACCEPT_RE.test(normalize(text));
}

export function hasPayWord(text: string): boolean {
  return PAY_RE.test(normalize(text));
}

export function isRefuseLabel(text: string): boolean {
  return isRejectText(text) || containsRejectPhrase(text) || isObjectText(text);
}

/** Nooit klikken: accepteren, betalen, inloggen, of een weigerknop zelf (die wil BannerBye klikken, niet wij). */
export function isUnsafeToClick(text: string): boolean {
  if (isRefuseLabel(text)) return true;
  if (hasPayWord(text)) return true;
  // Een expander met "accept" erin (bv. "Akzeptieren und weiter") is geen expander.
  if (hasAccept(text) && !isStepIntoText(text)) return true;
  return false;
}

export function isExpanderLabel(text: string): boolean {
  const n = normalize(text);
  if (!n || n.length > 60) return false;
  if (isUnsafeToClick(text)) return false;
  return isStepIntoText(text) || EXPANDER_RE.test(n);
}

/** Wat we in één toestand van de pagina zien. Puur data, zodat de regels testbaar zijn. */
export interface LayerSnapshot {
  labels: string[];
  /** Schakelaars/vinkjes in de banner die je kunt bedienen. */
  togglesEnabled: number;
  /** Daarvan staan er zoveel aan. */
  togglesOn: number;
}

export interface RouteVerdict {
  found: boolean;
  label?: string;
  why?: string;
}

/** Is er in deze toestand een gratis weigerroute? */
export function routeInLayer(layer: LayerSnapshot): RouteVerdict {
  const refuse = layer.labels.find(isRefuseLabel);
  if (refuse) return { found: true, label: refuse, why: 'weigerknop' };
  const save = layer.labels.find(isAmbiguousRejectText);
  if (save) {
    // Opslaan met alles uit = weigeren. Opslaan zonder schakelaars is
    // ambigu: we tellen het als route, zodat we in twijfel nooit sluiten.
    if (layer.togglesEnabled === 0 || layer.togglesOn === 0) {
      return { found: true, label: save, why: layer.togglesEnabled ? 'opslaan met alles uit' : 'opslaan-knop' };
    }
  }
  return { found: false };
}

export interface Exploration {
  ran: boolean;
  error?: string;
  route: RouteVerdict;
  /** Alle knopteksten die we in alle toestanden zagen. */
  labels: string[];
  /** Expanders die we geprobeerd hebben, en of dat lukte. */
  tried: Array<{ label: string; ok: boolean; note?: string }>;
  /** True als alle gevonden expanders geprobeerd zijn (niets overgeslagen). */
  complete: boolean;
  payLabels: string[];
  /**
   * Alleen als er een route gevonden is: wat er gebeurde toen we die knop
   * echt klikten. 'wall_remains' = de banner met betaalknop bleef staan, de
   * weigerknop leidt dus niet naar een gratis site (heise-patroon).
   * 'gone' = weigeren werkt, dan hoort BannerBye dit zelf te kunnen.
   */
  probe?: 'wall_remains' | 'gone' | 'failed';
}

export interface ExploreProfile {
  userAgent: string;
  viewport: { width: number; height: number };
  locale: string;
  isMobile: boolean;
  hasTouch: boolean;
  deviceScaleFactor: number;
  waitMs: number;
}

const MAX_CLICKS = 8;

/** Leest de banner-toestand in de pagina. Bewust zelfstandig (wordt geserialiseerd naar de pagina). */
function readLayerInPage(): { labels: string[]; togglesEnabled: number; togglesOn: number } {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const visible = (el: Element): boolean => {
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    const s = getComputedStyle(el as HTMLElement);
    return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05;
  };
  const cookieRe = /cookie|consent|privacy|datenschutz|privatsph|toestemming|einwilligung|consenso|consentement|gdpr|dsgvo|tracking|werbung|pubblicit|publicit/i;
  // Kandidaat-containers: dialogen en vaste/sticky lagen met cookietekst.
  const roots: Element[] = [];
  const all = Array.from(document.querySelectorAll('body *'));
  for (const el of all) {
    const s = getComputedStyle(el as HTMLElement);
    const isLayer = s.position === 'fixed' || s.position === 'sticky' ||
      el.getAttribute('role') === 'dialog' || el.getAttribute('aria-modal') === 'true';
    if (!isLayer || !visible(el)) continue;
    const r = (el as HTMLElement).getBoundingClientRect();
    if (r.width * r.height < vw * vh * 0.03) continue;
    if (!cookieRe.test((el as HTMLElement).innerText || '')) continue;
    if (roots.some((p) => p.contains(el))) continue;
    roots.push(el);
  }
  // Open shadow roots meenemen (DPG e.d.).
  const scopes: Array<Element | ShadowRoot> = [...roots];
  for (const el of all) {
    const sr = (el as HTMLElement).shadowRoot;
    if (sr && cookieRe.test(sr.textContent || '')) scopes.push(sr);
  }
  const labels: string[] = [];
  let togglesEnabled = 0;
  let togglesOn = 0;
  const seen = new Set<Element>();
  for (const scope of scopes) {
    for (const b of Array.from(scope.querySelectorAll('button, a, [role="button"], input[type="button"], input[type="submit"], summary'))) {
      if (seen.has(b) || !visible(b)) continue;
      seen.add(b);
      const t = ((b as HTMLInputElement).value || (b as HTMLElement).innerText || b.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim();
      if (t && t.length <= 120) labels.push(t);
    }
    for (const i of Array.from(scope.querySelectorAll('input[type="checkbox"], [role="switch"]'))) {
      const inp = i as HTMLInputElement;
      if (inp.disabled || i.getAttribute('aria-disabled') === 'true') continue;
      togglesEnabled++;
      const on = inp.type === 'checkbox' ? inp.checked : i.getAttribute('aria-checked') === 'true';
      if (on) togglesOn++;
    }
  }
  return { labels: Array.from(new Set(labels)), togglesEnabled, togglesOn };
}

/**
 * Opent de pagina en verkent de banner. Klikt uitsluitend expanders; na elke
 * klik die wegnavigeert laden we opnieuw en slaan we die expander over.
 */
export async function exploreRefuseRoutes(browser: Browser, url: string, profile: ExploreProfile): Promise<Exploration> {
  const result: Exploration = { ran: false, route: { found: false }, labels: [], tried: [], complete: false, payLabels: [] };
  const context = await browser.newContext({
    userAgent: profile.userAgent,
    viewport: profile.viewport,
    locale: profile.locale,
    isMobile: profile.isMobile,
    hasTouch: profile.hasTouch,
    deviceScaleFactor: profile.deviceScaleFactor,
    extraHTTPHeaders: { 'Accept-Language': profile.locale },
  });
  try {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForTimeout(Math.max(profile.waitMs, 3500));

    const allLabels = new Set<string>();
    const queue: string[] = [];
    const doneExp = new Set<string>();
    const absorb = (layer: LayerSnapshot): void => {
      for (const l of layer.labels) {
        allLabels.add(l);
        if (isExpanderLabel(l) && !doneExp.has(normalize(l)) && !queue.some((q) => normalize(q) === normalize(l))) queue.push(l);
      }
    };

    const first = (await page.evaluate(readLayerInPage)) as LayerSnapshot;
    if (!first.labels.length) {
      result.error = 'geen banner gevonden bij het verkennen';
      return result;
    }
    result.ran = true;
    absorb(first);
    let route = routeInLayer(first);

    let clicks = 0;
    while (!route.found && queue.length && clicks < MAX_CLICKS) {
      const label = queue.shift()!;
      doneExp.add(normalize(label));
      clicks++;
      const before = page.url();
      let ok = false;
      try {
        const loc = page.getByText(label, { exact: true }).first();
        await loc.click({ timeout: 3000 });
        await page.waitForTimeout(1800);
        ok = true;
      } catch {
        ok = false;
      }
      if (ok && page.url().split('#')[0] !== before.split('#')[0]) {
        // Weggenavigeerd (meestal een privacybeleid-link). Kijk of daar een
        // cookie-laag met een route staat; anders telt deze link als bekeken.
        await page.waitForTimeout(1500);
        const there = (await page.evaluate(readLayerInPage).catch(() => ({ labels: [], togglesEnabled: 0, togglesOn: 0 }))) as LayerSnapshot;
        const r2 = routeInLayer(there);
        result.tried.push({ label, ok: true, note: 'navigeerde weg' });
        if (r2.found) { route = { ...r2, why: `${r2.why} (op ${page.url().slice(0, 80)})` }; break; }
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 25000 }).catch(() => undefined);
        await page.waitForTimeout(Math.max(profile.waitMs, 3500));
        continue;
      }
      result.tried.push({ label, ok, ...(ok ? {} : { note: 'klik lukte niet' }) });
      const layer = (await page.evaluate(readLayerInPage)) as LayerSnapshot;
      absorb(layer);
      route = routeInLayer(layer);
    }
    result.route = route;
    result.labels = [...allLabels];
    result.payLabels = result.labels.filter((l) => hasPayWord(l));
    result.complete = route.found || (queue.length === 0 && result.tried.every((t) => t.ok));

    // Proef: de gevonden route echt klikken. Dat is altijd veilig, het is een
    // weigerknop of opslaan met alles uit. Daarna kijken of er nog een
    // cookie-laag met een betaalknop staat.
    if (route.found && route.label && !/\(op /.test(route.why ?? '')) {
      try {
        await page.getByText(route.label, { exact: true }).first().click({ timeout: 3000 });
        await page.waitForTimeout(3500);
        const after = (await page.evaluate(readLayerInPage)) as LayerSnapshot;
        const payAfter = after.labels.some((l) => hasPayWord(l));
        const consentAfter = after.labels.some((l) => hasAccept(l));
        result.probe = payAfter && consentAfter ? 'wall_remains' : after.labels.length === 0 || !consentAfter ? 'gone' : 'failed';
        for (const l of after.labels) if (!result.labels.includes(l)) result.labels.push(l);
        result.payLabels = result.labels.filter((l) => hasPayWord(l));
      } catch {
        result.probe = 'failed';
      }
    }
    return result;
  } catch (err) {
    result.error = err instanceof Error ? err.message.slice(0, 160) : String(err);
    return result;
  } finally {
    await context.close().catch(() => undefined);
  }
}

// ---------------------------------------------------------------------------
// 4. Beslisregel
// ---------------------------------------------------------------------------

export interface AutoCloseInput {
  claimed: 'wall' | 'accept_only';
  exploration: Exploration;
  /** Tweede controle (Claude) met de volledige knoplijst uit de verkenning. */
  secondCheck: 'none' | 'found' | 'unsure';
  /** Herlaadlus met de extensie gezien: dan nooit sluiten. */
  loop: boolean;
}

export interface AutoCloseDecision {
  close: boolean;
  reason: string;
}

export function decideAutoClose(input: AutoCloseInput): AutoCloseDecision {
  const e = input.exploration;
  if (input.loop) return { close: false, reason: 'herlaadlus met de extensie' };
  if (!e.ran) return { close: false, reason: `verkenning lukte niet (${e.error ?? 'onbekend'})` };
  if (e.route.found) {
    // heise-patroon: in het paneel kun je weigeren, maar daarna staat de
    // betaalmuur er nog. Dan is er geen gratis route naar de site.
    if (input.claimed === 'wall' && e.probe === 'wall_remains') {
      if (input.secondCheck === 'found' || input.secondCheck === 'none') {
        return { close: true, reason: `"${e.route.label}" geklikt, daarna stond de betaalmuur er nog: geen gratis route naar de site` };
      }
      return { close: false, reason: `tweede controle: ${input.secondCheck}` };
    }
    return { close: false, reason: `verkenning vond een route: "${e.route.label}" (${e.route.why})${e.probe === 'gone' ? ', en weigeren werkt: BannerBye zou dit zelf moeten kunnen' : ''}` };
  }
  if (!e.complete) return { close: false, reason: 'verkenning onvolledig: niet alle instellingenknoppen konden open' };
  if (input.claimed === 'wall' && e.payLabels.length === 0) {
    return { close: false, reason: 'als betaalmuur gemeld, maar geen betaalknop gezien' };
  }
  if (input.secondCheck !== 'none') return { close: false, reason: `tweede controle: ${input.secondCheck}` };
  return { close: true, reason: `alle ${e.tried.length} instellingenknop(pen) geopend, nergens een gratis weigerroute; tweede controle bevestigt` };
}
