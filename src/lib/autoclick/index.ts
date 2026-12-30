/**
 * Auto-click fallback orchestrator.
 *
 * Aanroepen vanuit een content script. Deze module:
 *   1. Probeert direct een reject-knop te vinden (tekst, taalonafhankelijke
 *      attribuut-hints, zin-fragmenten, ambiguous-met-context — zie finder.ts)
 *   2. Als die er niet is: probeert een step-into knop ("Meer opties" etc.)
 *      te klikken om een detail-paneel te openen, dan opnieuw te zoeken
 *      (dekt dark-pattern sites zoals fok.nl)
 *   3. Zet MutationObserver op de DOM voor banners die later renderen
 *   4. Stopt na een timeout (default 10s) — maar probeert ná die timeout,
 *      vóór we echt opgeven, nog één keer via on-device vertaling naar het
 *      Engels (translate.ts, v0.4.4) — de laatste redmiddel-laag voor talen
 *      die nergens anders gedekt zijn.
 *
 * Maximaal één klik-actie per "type" per page-load:
 *  - één step-into klik (idempotent)
 *  - één reject-klik (idempotent, beëindigt de flow)
 *
 * Voorkomt dat we per ongeluk meerdere knoppen klikken op een pagina,
 * en blokkeert oneindige loops als step-into geen bruikbaar paneel opent.
 */

import { findRejectButton, findStepIntoButton, findObjectButton, collectVisibleTextCandidates, isInCookieBanner } from './finder.ts';
import { traceIso, quoteText } from '../trace.ts';
import { isSubFrame } from '../frame-guard.ts';
import { tryTranslationFallback } from './translate.ts';
import { detectConsentOrPayWall } from './consent-wall.ts';

/** Hoe lang we proberen voordat we opgeven. */
const OBSERVE_TIMEOUT_MS = 10_000;

/** Verlengstap zolang de Autoconsent-laag nog met een herkende CMP bezig is. */
const EXTEND_STEP_MS = 1_000;

/** Absolute bovengrens, ook mét verlenging. */
const MAX_TOTAL_MS = 30_000;

/** Throttle voor MutationObserver — niet bij elke DOM-mutatie zoeken. */
const SCAN_THROTTLE_MS = 150;

/** Vertraging na step-into klik voordat we opnieuw scannen — geeft de
 * banner-UI tijd om het detail-paneel te renderen. */
const STEP_INTO_DELAY_MS = 500;

/** Wachttijd ná een weiger-klik voordat we verifiëren of de banner echt weg is. */
const VERIFY_DELAY_MS = 600;
/** v0.4.20: na een step-into tot zo lang blijven controleren of het paneel dicht gaat. */
const STEP_INTO_VERIFY_MS = 6_000;
/** v0.4.20: na zo lang zonder resultaat de opslaanknop één keer opnieuw klikken. */
const STEP_INTO_RECLICK_MS = 3_000;

/**
 * Herlaadlus-rem voor de step-into-pass (v0.4.7).
 *
 * Een step-into-klik hoort een paneel in dezelfde pagina te openen. Doet hij
 * dat niet maar laadt het document opnieuw, dan is de kans groot dat wij die
 * navigatie zelf veroorzaakten — en bij de volgende lading zouden we precies
 * hetzelfde doen. Daarom: na een step-into-klik een tijdstempel wegschrijven,
 * en binnen het venster hieronder geen tweede step-into proberen op dezelfde
 * origin. De directe weiger-passes blijven gewoon draaien; alleen deze laatste
 * redmiddel-pass wordt overgeslagen.
 *
 * Opzettelijk een tweede vangrail naast `isSafeToClick` in finder.ts: die
 * dekt de bekende oorzaak (een link die wegnavigeert), deze dekt élke
 * onbekende manier waarop een step-into-klik tot een nieuwe lading leidt.
 * Zelfde gedachte als `recentlyAppliedAndReloaded()` in cmp.content.ts.
 */
const STEP_INTO_GUARD_KEY = '__bannerbye_stepinto';
const STEP_INTO_GUARD_MS = 30_000;

function stepIntoRecentlyNavigated(): boolean {
  try {
    const raw = sessionStorage.getItem(STEP_INTO_GUARD_KEY);
    if (!raw) return false;
    const at = Number(raw);
    if (!Number.isFinite(at)) return false;
    return Date.now() - at <= STEP_INTO_GUARD_MS;
  } catch {
    // sessionStorage kan gooien (private mode, afgeschermde origin).
    // Dan liever gewoon doorgaan dan de pass helemaal verliezen.
    return false;
  }
}

function markStepInto(): void {
  try {
    sessionStorage.setItem(STEP_INTO_GUARD_KEY, String(Date.now()));
  } catch {
    // Zie hierboven: niet kunnen onthouden is geen reden om te stoppen.
  }
}

export interface AutoClickResult {
  clicked: boolean;
  /**
   * True als de banner ná de weiger-klik ook echt verdwenen is (geverifieerd).
   * False = geklikt maar de banner staat er nog (klik werkte niet).
   */
  verified?: boolean;
  /** Tekst van de geklikte reject-knop, voor logging/debug. */
  buttonText?: string;
  /** True als we via step-into de reject-knop bereikten. */
  viaStepInto?: boolean;
  /**
   * v0.4.11: er is niet geklikt omdat dit een consent-or-pay-muur is
   * (toestemmen of betalen, geen gratis weigerroute). Die keuze blijft bij
   * de gebruiker; de popup toont dat als 'wall' in plaats van 'clean'.
   */
  wall?: boolean;
  /**
   * True als we de knop alleen via de on-device vertaal-fallback vonden
   * (v0.4.4, translate.ts) — knoptekst matchte geen enkele bundled/remote
   * keyword, maar wél na vertaling naar het Engels.
   */
  viaTranslation?: boolean;
  /** Hoe lang het duurde voor we 'm vonden (ms na start). */
  elapsedMs: number;
  /** v0.4.19: er is (ook) een bezwaarknop geklikt (bezwaarlaag). */
  viaObject?: boolean;
}

/**
 * Is de banner ná een weiger-klik nog echt aanwezig? Bewust onafhankelijk van
 * onze eigen prehide (die `opacity:0` gebruikt): we checken op verwijderd/
 * verborgen via DOM-connectie, display/visibility en grootte — NIET op opacity.
 * Een echte CMP-dismissal verwijdert de banner of zet 'm op display:none.
 */
function bannerStillPresent(el: Element): boolean {
  if (!el.isConnected) return false;
  try {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden') return false;
  } catch {
    return false;
  }
  const r = el.getBoundingClientRect();
  return r.width > 0 || r.height > 0;
}

/**
 * v0.4.20 (altrosonno.it, Wix): na "Impostazioni" → "Salva" is de weigering
 * opgeslagen en het paneel dicht, maar de eerste laag blijft soms staan als we
 * vroeg klikken (Wix hydrateert de banner nog). Dan zoeken we in dezelfde
 * banner een sluitknop (X) en klikken die: de keuze ligt al vast, sluiten
 * verandert niets meer aan de toestemming. Alleen knoppen zonder zichtbare
 * tekst of met een kruisje, zodat een "Accetta" of "OK" er nooit onder valt.
 */
const CLOSE_LABEL_RE = /(^|[\s_-])(close|dismiss|chiudi|schlie(ß|ss)en|fermer|cerrar|fechar|sluiten|zamknij|закрыть|κλείσιμο)([\s_-]|$)/i;
const CLOSE_GLYPH_RE = /^[×✕✖╳xX]$/;

function findCloseButtonNear(anchor: Element): HTMLElement | null {
  let scope: Element | null = anchor.parentElement;
  for (let depth = 0; scope && depth < 6; depth++, scope = scope.parentElement) {
    const cands = scope.querySelectorAll<HTMLElement>('button, [role="button"]');
    for (const el of Array.from(cands)) {
      if (el === anchor || el.contains(anchor)) continue;
      if (!bannerStillPresent(el)) continue;
      const text = (el.innerText || el.textContent || '').trim();
      if (text && !CLOSE_GLYPH_RE.test(text)) continue;
      const hints = [
        el.getAttribute('aria-label'),
        el.getAttribute('title'),
        el.getAttribute('data-hook'),
        el.getAttribute('data-testid'),
        el.id,
        typeof el.className === 'string' ? el.className : '',
      ].filter(Boolean).join(' ');
      if (CLOSE_GLYPH_RE.test(text) || CLOSE_LABEL_RE.test(hints)) return el;
    }
  }
  return null;
}

/**
 * v0.4.12: één regel voor de trace als laag 5 het opgeeft — zegt een
 * technische melder meteen óf er überhaupt een banner herkend is.
 */
function giveUpSummary(elapsedMs: number): string {
  let total = 0;
  let inBanner = 0;
  try {
    const cands = collectVisibleTextCandidates();
    total = cands.length;
    for (const c of cands) {
      if (isInCookieBanner(c.el)) inBanner++;
    }
  } catch {
    // telling is bijzaak
  }
  const where = isSubFrame() ? 'this frame' : 'main frame';
  if (total === 0) return `gave up after ${elapsedMs} ms: no visible clickable elements with text in ${where}`;
  if (inBanner === 0) {
    return `gave up after ${elapsedMs} ms: ${total} visible buttons, none inside something that looks like a cookie banner`;
  }
  return `gave up after ${elapsedMs} ms: ${inBanner} buttons in cookie context, none matched a reject keyword (possible language gap)`;
}

/**
 * Start de auto-click fallback. Geeft een Promise terug die resolved
 * zodra de knop is geklikt of de timeout is verstreken.
 */
/**
 * v0.4.15 (twinseasons.de, ticket mrjz-a3d7): klik die ook werkt op
 * `<a href="javascript:…">`. Dit script draait in ISOLATED world; een gewone
 * `.click()` op zo'n anchor voert de javascript:-URL daar uit (waar de
 * paginafunctie niet bestaat) of wordt stil geblokkeerd. "Alles ablehnen" op
 * twinseasons.de is precies zo'n link: herkend, geklikt, niets gebeurd.
 * Voor die anchors vragen we de background om de klik in MAIN world te doen
 * (`bb:main-click`, zelfde brug als de Autoconsent-eval). Lukt dat niet
 * (MV2 zonder scripting-API), dan blijft de gewone klik de fallback.
 */
function clickElement(el: HTMLElement): void {
  const href = el.tagName === 'A' ? (el.getAttribute('href') ?? '').trim().toLowerCase() : '';
  if (!href.startsWith('javascript:')) {
    el.click();
    return;
  }
  const id = Math.random().toString(36).slice(2, 10);
  el.setAttribute('data-bb-click', id);
  let handled = false;
  try {
    Promise.resolve(
      chrome.runtime.sendMessage({ type: 'bb:main-click', clickId: id }) as Promise<
        { ok?: boolean; clicked?: boolean } | undefined
      >,
    )
      .then((res) => {
        handled = !!res?.ok && !!res.clicked;
        if (!handled) {
          el.removeAttribute('data-bb-click');
          el.click();
        }
      })
      .catch(() => {
        el.removeAttribute('data-bb-click');
        el.click();
      });
  } catch {
    el.removeAttribute('data-bb-click');
    el.click();
  }
}

export function startAutoClick(
  options: { timeoutMs?: number; objectToExempt?: boolean } = {},
): Promise<AutoClickResult> {
  const timeoutMs = options.timeoutMs ?? OBSERVE_TIMEOUT_MS;
  // v0.4.19: bezwaarlaag staat standaard aan; alleen expliciet false zet 'm uit.
  const objectEnabled = options.objectToExempt !== false;
  const startTime = Date.now();

  return new Promise((resolve) => {
    let resolved = false;
    let verifying = false;
    let stepIntoClicked = false;
    let objectClicked = false;
    /** v0.4.20: de step-into-knop (eerste laag), voor de controle na de klik. */
    let stepIntoEl: HTMLElement | null = null;
    let throttleTimeoutId = 0;
    let pendingScan = false;
    // v0.3.2 (#154 hotfix): observer/timeoutId hier al declareren (i.p.v. pas
    // na de eerste tryClick()-aanroep verderop) — voorkomt dat `finish()` ze
    // sluit over bindings die op dat punt in de scope nog niet bestaan. Puur
    // JS-semantisch was de oude volgorde correct (finish() wordt nooit sync
    // aangeroepen vanuit de eerste tryClick()), maar een Chrome Web Store
    // foutrapport op v0.3.1 liet op sommige sites toch een "Cannot access
    // before initialization" zien in dit bestand — vermoedelijk een
    // bundler/minifier-scope-edge-case. Deze herschikking sluit dat risico
    // structureel uit, ongeacht de exacte oorzaak.
    let observer: MutationObserver | undefined;
    let timeoutId = 0;

    const finish = (result: AutoClickResult): void => {
      if (resolved) return;
      resolved = true;
      observer?.disconnect();
      window.removeEventListener('bb:consent-released', scheduleScan);
      window.clearTimeout(timeoutId);
      window.clearTimeout(throttleTimeoutId);
      resolve(result);
    };

    /**
     * Eén poging: vind reject-knop direct, of probeer step-into als
     * we die nog niet eerder hebben geprobeerd.
     */
    const tryClick = (): void => {
      if (resolved || verifying) return;
      // Autoconsent-laag (Fase 1) handelt bekende CMP's zelf af. Zolang die
      // actief is of al klaar is, laat de generieke laag deze pagina met rust
      // (voorkomt dubbel klikken/tellen). Flags staan op de gedeelde window.
      const w = window as Window;
      if (w.__bbConsentHandled || w.__bbConsentActive) return;

      // v0.4.11 (netzwelt.de): consent-or-pay-muur → bewust niets klikken,
      // wel melden. Vóór de passes, zodat geen enkele pass per ongeluk de
      // "weigeren = abonneren"-knop kan raken. Zie consent-wall.ts.
      if (detectConsentOrPayWall()) {
        traceIso('wall', `consent-or-pay wall: pay button + consent button, no free reject → left alone (${Date.now() - startTime} ms)`);
        finish({ clicked: false, wall: true, elapsedMs: Date.now() - startTime });
        return;
      }

      // PASS 1+2: directe reject-knop. Na een step-into klik passen we
      // de relax-flag toe — we zitten dan al in een cookie-flow, en het
      // detail-paneel is vaak een full-page replacement zonder fixed
      // overlay meer (zoals fok.nl's "Keuze aanpassen"-paneel).
      const reject = findRejectButton(stepIntoClicked || objectClicked);
      if (reject) {
        const buttonText = (reject.innerText || reject.textContent || '').trim();
        try {
          clickElement(reject);
        } catch (err) {
          console.warn('[BannerBye] reject click failed:', err);
          return; // klik faalde → blijf proberen
        }
        // Geklikt. Verifieer ná een korte delay of de banner écht weg is,
        // i.p.v. blind aannemen dat de klik werkte. `verifying` blokkeert
        // ondertussen nieuwe klik-pogingen; finish() ruimt observer/timeouts op.
        verifying = true;
        const viaStepInto = stepIntoClicked;
        const viaObject = objectClicked;
        const clickedAt = Date.now();
        let reclicked = false;
        const verifyStep = (): void => {
          if (resolved) return;
          let verified = !bannerStillPresent(reject);
          // v0.4.20 (altrosonno.it, Wix): na een step-into sluit het paneel
          // soms pas seconden later (banner nog niet gehydrateerd). Dan nog
          // even blijven kijken; na 3 s één keer opnieuw klikken.
          if (!verified && viaStepInto && Date.now() - clickedAt < STEP_INTO_VERIFY_MS) {
            if (!reclicked && Date.now() - clickedAt > STEP_INTO_RECLICK_MS) {
              reclicked = true;
              try { clickElement(reject); } catch { /* volgende ronde */ }
            }
            window.setTimeout(verifyStep, 500);
            return;
          }
          // v0.4.20: paneel weg, eerste laag nog in beeld → sluitknop.
          if (verified && viaStepInto && stepIntoEl && bannerStillPresent(stepIntoEl)) {
            const closeBtn = findCloseButtonNear(stepIntoEl);
            if (closeBtn) {
              try {
                clickElement(closeBtn);
                traceIso('click', `first layer still visible after save → closed via ${quoteText(closeBtn.getAttribute('aria-label') || 'close button')}`);
              } catch (err) {
                console.warn('[BannerBye] close click failed:', err);
              }
            } else {
              verified = false;
            }
          }
          traceIso(
            'click',
            `clicked ${quoteText(buttonText)}${viaStepInto ? ' (after step-into)' : ''} → ${verified ? 'banner gone' : 'banner still visible'} (${Date.now() - startTime} ms)`,
          );
          finish({
            clicked: true,
            verified,
            buttonText,
            viaStepInto,
            viaObject,
            elapsedMs: Date.now() - startTime,
          });
        };
        window.setTimeout(verifyStep, VERIFY_DELAY_MS);
        return;
      }

      // PASS 2.5 (v0.4.19, bezwaarlaag): geen weigerknop, wél een
      // "Object all"/"Bezwaar maken"-knop in de banner → die eerst, één keer.
      // Sluit de banner zelden; daarna zoeken PASS 1+2 met ontspannen context
      // naar "Opslaan"/"Bevestigen" om de keuze vast te leggen.
      if (objectEnabled && !objectClicked) {
        const obj = findObjectButton();
        if (obj) {
          objectClicked = true;
          traceIso('click', `object button ${quoteText((obj.innerText || obj.textContent || '').trim())} (objection layer)`);
          try {
            clickElement(obj);
            window.setTimeout(scheduleScan, STEP_INTO_DELAY_MS);
          } catch (err) {
            console.warn('[BannerBye] object click failed:', err);
          }
          return;
        }
      }

      // PASS 3: step-into (eenmalig per page-load). v0.4.2 (#170): niet in
      // frames waar de Autoconsent-laag het instellingenpaneel zelf beheert
      // (Sourcepoint) — zie __bbStepIntoBlocked in autoconsent-layer.ts.
      if (stepIntoClicked || w.__bbStepIntoBlocked) return;
      // v0.4.7: zie STEP_INTO_GUARD_KEY hierboven. Deed een step-into-klik op
      // deze origin zojuist een nieuwe paginalading ontstaan, dan slaan we de
      // pass over in plaats van de lus opnieuw te starten.
      if (stepIntoRecentlyNavigated()) return;
      const stepInto = findStepIntoButton();
      if (!stepInto) return;

      stepIntoClicked = true;
      stepIntoEl = stepInto;
      markStepInto();
      traceIso('click', `no reject button yet → step-into ${quoteText((stepInto.innerText || stepInto.textContent || '').trim())}`);
      try {
        clickElement(stepInto);
        // De click triggert DOM-mutaties die de observer pickt — maar we
        // schedulen ook een expliciete delayed scan als backup, voor het
        // geval het detail-paneel via CSS-transition komt zonder DOM-change.
        window.setTimeout(scheduleScan, STEP_INTO_DELAY_MS);
      } catch (err) {
        console.warn('[BannerBye] step-into click failed:', err);
      }
    };

    /** Throttled scan-trigger voor de MutationObserver. */
    const scheduleScan = (): void => {
      if (pendingScan || resolved) return;
      pendingScan = true;
      throttleTimeoutId = window.setTimeout(() => {
        pendingScan = false;
        tryClick();
      }, SCAN_THROTTLE_MS);
    };

    // Direct proberen — knop kan al aanwezig zijn op document_idle.
    tryClick();
    if (resolved || verifying) return;

    // v0.4.21: laag 3 laat los → meteen opnieuw kijken. Naam staat ook in
    // autoconsent-layer.ts; niet importeren, dat trekt de regelbundel mee.
    window.addEventListener('bb:consent-released', scheduleScan);

    observer = new MutationObserver(scheduleScan);
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
    });

    // Geef het op na timeoutMs — tenzij de Autoconsent-laag (laag 3) op dat
    // moment nog bezig is met een herkende CMP. Dan verlengen we in stapjes
    // (tot MAX_TOTAL_MS) en doen we, zodra die laag loslaat, nog één scan.
    // v0.4.2 (#170): zonder dit gaf laag 5 op zalando.nl na 10 s op terwijl
    // laag 3 nog aan het zoeken was; toen laag 3 losliet was er niemand meer
    // om "Alleen noodzakelijke" te klikken.
    const onTimeout = (): void => {
      if (resolved) return;
      const w = window as Window;
      if (
        w.__bbConsentActive &&
        !w.__bbConsentHandled &&
        Date.now() - startTime < MAX_TOTAL_MS
      ) {
        timeoutId = window.setTimeout(onTimeout, EXTEND_STEP_MS);
        return;
      }
      tryClick();
      if (resolved || verifying) return;

      // Laatste redmiddel vóór we opgeven: on-device vertaling (v0.4.4,
      // zie translate.ts). Async, dus los van de rest van deze verder
      // synchrone flow — vandaar de IIFE. Faalt altijd stil binnen budget;
      // een parallelle MutationObserver-scan kan intussen nog steeds winnen
      // (resolved-check ná de await beschermt daartegen).
      void (async () => {
        const translated = await tryTranslationFallback();
        if (resolved || verifying) return;
        if (!translated) {
          traceIso('click', giveUpSummary(Date.now() - startTime));
          finish({ clicked: false, elapsedMs: Date.now() - startTime });
          return;
        }
        traceIso('click', `on-device translation matched ${quoteText((translated.innerText || translated.textContent || '').trim())}`);

        const buttonText = (translated.innerText || translated.textContent || '').trim();
        try {
          clickElement(translated);
        } catch (err) {
          console.warn('[BannerBye] translated reject click failed:', err);
          finish({ clicked: false, elapsedMs: Date.now() - startTime });
          return;
        }

        verifying = true;
        window.setTimeout(() => {
          finish({
            clicked: true,
            verified: !bannerStillPresent(translated),
            buttonText,
            viaTranslation: true,
            elapsedMs: Date.now() - startTime,
          });
        }, VERIFY_DELAY_MS);
      })();
    };
    timeoutId = window.setTimeout(onTimeout, timeoutMs);
  });
}
