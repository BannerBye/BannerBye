/**
 * BannerBye — background service worker
 *
 * Verantwoordelijkheden:
 *  - Initialiseren bij install (defaults zetten, onboarding-tab openen)
 *  - GPC-header-rules dynamisch beheren afhankelijk van enabled-state
 *  - Active-flag bridge via dynamic content script registration
 *
 * v0.2.0 — active-flag bridge:
 *  Dynamische registratie van MAIN-world content scripts (via
 *  chrome.scripting.registerContentScripts) die `window.__bannerbyeState`
 *  zetten op 'active' / 'disabled' / 'paused'. Onze TCF/CMP/GPC content
 *  scripts checken die flag aan het begin van main() en doen early-return
 *  als state !== 'active'.
 *
 *  Waarom registerContentScripts en niet executeScript? Bij executeScript
 *  via tabs.onUpdated of webNavigation.onBeforeNavigate is er een race:
 *  Chrome wacht niet op de async listener voor de navigation doorgaat,
 *  dus MAIN-world document_start scripts kunnen al gerund hebben voordat
 *  onze flag-set arriveert. Dynamic content scripts daarentegen worden
 *  door Chrome zelf geïnstalleerd in dezelfde injection-pipeline als
 *  manifest-scripts — gegarandeerd op de juiste timing.
 *
 *  Bij elke settings-change unregistert het background de oude flag-
 *  scripts en registreert nieuwe op basis van enabled + pausedSites.
 *
 * GPC-header (DNR) zit los van de bridge. Globaal uit → ruleset
 * uitgeschakeld. Per-site pause raakt alleen JS-injecties, niet de
 * header — een gepauseerde site krijgt nog wel het Sec-GPC signaal.
 */

import { defineBackground } from 'wxt/sandbox';
import {
  getSettings,
  getStats,
  markInstalled,
  incrementBlocked,
  markUnlockedAndPending,
  markReportFixed,
  recordActivity,
  recordReask,
  markNativeGpcSeen,
} from '@/lib/storage';
import { normalizeHost } from '@/lib/host';
import { injectIntoOpenTabs } from '@/lib/open-tabs';
import type { SyncedSettings } from '@/lib/types';
import { computeNewUnlocks, MILESTONES } from '@/lib/milestones';
import {
  fetchRemoteRules,
  scheduleRulesFetch,
  isRulesFetchAlarm,
} from '@/lib/rules/fetcher';
import { TICKET_ALARM_NAME, runTicketCheckFromBackground, scheduleTicketCheck } from '@/lib/tickets';
// v0.4.2 (#170): de eval-snippets van de Autoconsent-regels (~86 kleine,
// zelfstandige functies). Alleen dít object wordt meegebundeld — de rest van
// de library blijft in content-scripts/autoconsent-engine.js.
import { evalSnippets } from '@duckduckgo/autoconsent';
// v0.4.8: algemene herlaadrem boven alle lagen — zie lib/reload-brake.ts.
import {
  ReloadBrake,
  applyStormPause,
  pruneStormPauses,
  STORM_PAUSE_RESTART_MIN_AGE_MS,
} from '@/lib/reload-brake';
// v0.4.12: technische trace per tab voor de "Details"-link in de popup.
import { TRACE_EVENT, MAX_STEPS, cleanTraceMsg, isTraceLayer } from '@/lib/trace';
import type { TabTrace, TraceLayer } from '@/lib/trace';
// v0.4.8: bewijs naar de Apple host-app (alleen Safari) — zie lib/native-proof.ts.
import { sendProofToHostApp } from '@/lib/native-proof';

const GPC_RULESET_ID = 'gpc-headers';
// v0.3.2 (#158 hotfix): rules/gpc-headers.json beperkt Sec-GPC-header-injectie
// tot resourceTypes main_frame/sub_frame. Stond eerder ook op script, stylesheet,
// xmlhttprequest, websocket, media, font, object, ping, csp_report, other — dat
// brak Google Sheets' laadproces (declarativeNetRequest die de header op élke
// subresource zet corrumpeert kennelijk Google's edge-cache/service-worker voor
// complexe SPA's). Het GPC-signaal hoort sowieso op page-niveau te landen (plus
// de JS-property via gpc.content.ts) — nooit meer verbreden naar subresources
// zonder eerst tegen een zware SPA (Sheets/Docs/Gmail) te testen.

/**
 * IDs van alle dynamisch geregistreerde content scripts.
 *
 * Flag-setters (zetten window.__bannerbyeState in MAIN world):
 *  - 'bb-flag-active'   alles BEHALVE paused + SaaS
 *  - 'bb-flag-paused'   alleen paused-hosts
 *  - 'bb-flag-disabled' alles, alleen bij globaal uit
 *
 * Effectief-werkende content scripts (alleen geregistreerd bij globaal aan):
 *  - 'bb-tcf'  TCF-spoof — runt na bb-flag-active, vóór page-scripts
 *  - 'bb-cmp'  CMP-handlers
 *  - 'bb-gpc'  navigator.globalPrivacyControl-injectie
 *
 * Waarom dynamisch? Manifest-static content scripts runnen volgens Chrome
 * MV3-spec vóór dynamic content scripts in dezelfde world + run_at. Dat
 * is precies de race waar TCF/CMP/GPC z'n flag-check 'undefined' kreeg.
 * Door TCF/CMP/GPC ook dynamic te registreren NA de flag-setters, garandeer
 * we de volgorde: flag eerst, dan spoof. Per-site pause werkt nu écht.
 */
const BB_DYNAMIC_IDS = [
  'bb-flag-active',
  // 'bb-flag-paused' was hier voor v0.2.0 #113. Veroorzaakte witte pagina op
  // zalando.nl bij 4× refresh in paused-state. Verwijderd — onze excludeMatches
  // op TCF/CMP/GPC handelen paused-hosts al af. Behoud ID in unregister-lijst
  // voor cleanup van oude installs die het script nog geregistreerd hebben.
  'bb-flag-paused',
  'bb-flag-disabled',
  'bb-gpc',
  'bb-tcf',
  'bb-cmp',
] as const;

/**
 * Excludes voor de dynamisch geregistreerde content scripts. Gespiegeld
 * uit de excludeMatches die TCF/CMP/GPC scripts hadden bij MV2 manifest-
 * registratie, plus v0.1.4 SaaS-hosts.
 *
 * Zonder deze excludes zouden onze dynamic scripts op PDF-viewers en
 * Exact Online runnen — wat we juist via v0.1.2 en v0.1.4 vermeden hebben.
 */
const PDF_VIEWER_EXCLUDES: string[] = [
  '*://*/*.pdf',
  '*://*/*.PDF',
  '*://*/*PdfViewer*',
  '*://*/*pdfviewer*',
  '*://*/*PDFViewer*',
  '*://*/*pdf-viewer*',
  '*://*/*PdfViewer.aspx*',
  '*://*/*Viewer.aspx*',
  '*://*/*viewer.aspx*',
];

const ENTERPRISE_SAAS_EXCLUDES: string[] = [
  '*://*.exactonline.nl/*',
  '*://*.exactonline.be/*',
  '*://*.exactonline.com/*',
  '*://*.exactonline.co.uk/*',
  '*://*.exactonline.de/*',
  '*://*.exactonline.fr/*',
  '*://*.exactonline.es/*',
];

const BASE_EXCLUDES: string[] = [
  ...PDF_VIEWER_EXCLUDES,
  ...ENTERPRISE_SAAS_EXCLUDES,
];

/**
 * Bouw match-patterns voor een hostname (genormaliseerd, zonder www.).
 * We dekken zowel de apex (`nu.nl`) als alle subdomeinen (`*.nu.nl`) af —
 * de meeste sites serveren content vanaf beide.
 */
function hostMatchPatterns(host: string): string[] {
  return [`*://${host}/*`, `*://*.${host}/*`];
}

/**
 * Registreer de juiste flag-setter content scripts op basis van settings.
 *
 * Workflow:
 *   1. Verwijder alle bestaande bannerbye-flag-* scripts (idempotent).
 *   2. Bepaal config aan de hand van enabled + pausedSites.
 *   3. Registreer nieuwe scripts via chrome.scripting.registerContentScripts.
 *
 * Cross-browser:
 *  - Chrome MV3 + Firefox MV3: chrome.scripting beschikbaar — werkt.
 *  - Firefox MV2 / Safari MV2: chrome.scripting is undefined — fallback:
 *    behoud v0.1.x gedrag (flag wordt niet gezet, content scripts treaten
 *    als 'active'). Niet ideaal maar geen regressie.
 */
async function syncFlagSetterScripts(settings: SyncedSettings): Promise<void> {
  if (typeof chrome.scripting?.registerContentScripts !== 'function') {
    // MV2 fallback — niets te doen. v0.1.x gedrag blijft.
    return;
  }
  // v0.4.10: Safari slaat de dynamische registratie over. Safari kent
  // chrome.scripting wél, maar (1) de Xcode-wrapper bundelt `state/` niet
  // mee, dus 'bb-flag-active' faalde bij élke start met "Unable to find
  // state/flag-active.js" in de console (melding gebruiker 16 okt 2026), en
  // (2) gpc/tcf/cmp staan in het Safari-manifest al statisch, dus de
  // dynamische kopieën draaiden er dubbel. Pauze per site loopt in Safari
  // via de localStorage-marker van bridge.content.ts (0.4.6).
  if ((import.meta as unknown as { env: { BROWSER: string } }).env.BROWSER === 'safari') {
    return;
  }

  // STEP 1: unregister bestaande BB-scripts (alle 6 IDs, idempotent).
  try {
    const existing = await chrome.scripting.getRegisteredContentScripts({
      ids: BB_DYNAMIC_IDS as unknown as string[],
    });
    if (existing.length > 0) {
      await chrome.scripting.unregisterContentScripts({
        ids: existing.map((s) => s.id),
      });
    }
  } catch {
    // Geen bestaande scripts of API faalt — verder gaan.
  }

  // STEP 2: bouw de nieuwe scripts.
  // Type-cast op 'MAIN' want @types/chrome heeft ExecutionWorld als literal
  // type maar TypeScript inferred string vanuit object-literal.
  const MAIN: chrome.scripting.ExecutionWorld = 'MAIN';

  const pausedPatterns = settings.pausedSites.flatMap(hostMatchPatterns);

  const scripts: chrome.scripting.RegisteredContentScript[] = [];

  if (!settings.enabled) {
    // Globaal uit → één flag-script. Geen TCF/CMP/GPC registreren.
    // De DNR-rule wordt elders uitgeschakeld (syncGpcRuleset).
    scripts.push({
      id: 'bb-flag-disabled',
      matches: ['<all_urls>'],
      excludeMatches: BASE_EXCLUDES,
      js: ['state/flag-disabled.js'],
      runAt: 'document_start',
      world: MAIN,
      allFrames: true,
      persistAcrossSessions: false,
    });
  } else {
    // Globaal aan. Volgorde van registratie bepaalt injection-volgorde:
    // flag-setters EERST (zodat window.__bannerbyeState gezet is),
    // dan TCF/CMP/GPC (die de flag lezen voordat ze hun spoof installeren).
    const activeExcludes = [...pausedPatterns, ...BASE_EXCLUDES];

    scripts.push({
      id: 'bb-flag-active',
      matches: ['<all_urls>'],
      excludeMatches: activeExcludes,
      js: ['state/flag-active.js'],
      runAt: 'document_start',
      world: MAIN,
      allFrames: true,
      persistAcrossSessions: false,
    });

    // v0.2.0 (#113): bb-flag-paused is opzettelijk NIET meer geregistreerd.
    // Op paused-hosts veroorzaakte deze script een witte pagina bij sommige
    // sites (zalando.nl, 4× refresh). Architecturaal is hij ook redundant:
    // TCF/CMP/GPC scripts zijn al uitgesloten op paused-hosts via de
    // excludeMatches van bb-flag-active. Hun defense-in-depth check
    // readActiveState() krijgt op paused-hosts 'active' (default fallback),
    // maar ze runnen er niet eens — geen risico.

    // TCF/CMP/GPC dynamisch — alleen waar flag-active runt. Op paused hosts
    // én PDF-viewers + SaaS-excludes blijven ze uit. Onze defense-in-depth
    // (early-return check in elke script op readActiveState) blijft staan
    // als safety net voor edge cases (cross-frame state mismatch e.d.).
    scripts.push({
      id: 'bb-gpc',
      matches: ['<all_urls>'],
      excludeMatches: activeExcludes,
      js: ['content-scripts/gpc.js'],
      runAt: 'document_start',
      world: MAIN,
      allFrames: true,
      persistAcrossSessions: false,
    });
    scripts.push({
      id: 'bb-tcf',
      matches: ['<all_urls>'],
      excludeMatches: activeExcludes,
      js: ['content-scripts/tcf.js'],
      runAt: 'document_start',
      world: MAIN,
      allFrames: true,
      persistAcrossSessions: false,
    });
    scripts.push({
      id: 'bb-cmp',
      matches: ['<all_urls>'],
      excludeMatches: activeExcludes,
      js: ['content-scripts/cmp.js'],
      runAt: 'document_start',
      world: MAIN,
      // CMP-handler doet detect() per-document; iframes worden door TCF
      // afgehandeld. Zelfde gedrag als v0.1.x defineContentScript.
      allFrames: false,
      persistAcrossSessions: false,
    });
  }

  // STEP 3: register per-script. We blijven bij per-script registratie
  // (i.p.v. bulk) zodat een fout op één script de andere niet meeneemt —
  // bv. een corrupte exclude-pattern op één script niet de hele bridge
  // breekt. Alleen errors loggen.
  for (const script of scripts) {
    try {
      await chrome.scripting.registerContentScripts([script]);
    } catch (err) {
      console.error('[BannerBye] register failed for', script.id, ':', err);
    }
  }
}

/**
 * v0.4.2 (#212): injecteer de Autoconsent-motor in één specifiek frame.
 *
 * Chrome/Firefox/Safari met de scripting-API: `chrome.scripting.executeScript`
 * met `frameIds` (en `injectImmediately` waar ondersteund — Firefox negeert
 * onbekende velden en injecteert dan op document_idle, wat prima is: onze
 * eigen prehide.ts dekt de bekende containers intussen al). Oudere MV2-
 * omgevingen zonder scripting-API vallen terug op `tabs.executeScript`.
 * Het engine-bestand staat in content-scripts/ zodat de Safari-wrapper 'm
 * automatisch meebundelt (folder-reference, SKILL.md §7).
 */
async function injectAutoconsentEngine(tabId: number, frameId: number): Promise<void> {
  const file = 'content-scripts/autoconsent-engine.js';
  try {
    if (typeof chrome.scripting?.executeScript === 'function') {
      await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frameId] },
        files: [file],
        injectImmediately: true,
      });
      return;
    }
    const tabsApi = chrome.tabs as unknown as {
      executeScript?: (
        tabId: number,
        details: { file: string; frameId: number; runAt: string },
      ) => Promise<unknown>;
    };
    if (typeof tabsApi.executeScript === 'function') {
      await tabsApi.executeScript(tabId, { file: '/' + file, frameId, runAt: 'document_start' });
    }
  } catch (err) {
    // Frame kan al weg zijn (navigatie), of een chrome://-pagina — niet kritiek:
    // de overige lagen draaien gewoon.
    console.warn('[BannerBye] autoconsent-engine injectie mislukt:', err);
  }
}

/**
 * v0.4.2 (#170): MAIN-world eval-brug voor de Autoconsent-motor.
 *
 * Een deel van de DDG-regels (Usercentrics, Cookiebot, consentmanager, …)
 * stelt vragen aan de pagina-context ("bestaat window.UC_UI?", "weiger via
 * de API") als eval-snippet. De motor draait in ISOLATED world en kan daar
 * niet bij; wij voeren het snippet hier uit met `chrome.scripting.executeScript`
 * + `world: 'MAIN'` + het snippet als `func` — geen string-eval, dus ook geen
 * CSP-probleem. Dit is exact DDG's eigen MV3-route.
 *
 * Antwoord `{ ok: false }` betekent "kon hier niet" (onbekend snippet, geen
 * scripting-API, of oudere Firefox/Safari zonder MAIN-world-executeScript);
 * de motor valt dan terug op een DOM-shim of `false`.
 */
async function evalAutoconsentSnippet(
  tabId: number,
  frameId: number,
  snippetId: unknown,
): Promise<{ ok: boolean; result?: boolean }> {
  if (typeof snippetId !== 'string') return { ok: false };
  const fn = (evalSnippets as Record<string, (() => unknown) | undefined>)[snippetId];
  if (typeof fn !== 'function') return { ok: false };
  if (typeof chrome.scripting?.executeScript !== 'function') return { ok: false };
  try {
    const MAIN_WORLD: chrome.scripting.ExecutionWorld = 'MAIN';
    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      world: MAIN_WORLD,
      func: fn,
    });
    return { ok: true, result: !!results?.[0]?.result };
  } catch {
    // Frame weg, chrome://-pagina, of geen MAIN-world-ondersteuning.
    return { ok: false };
  }
}

/**
 * v0.4.15 (twinseasons.de, ticket mrjz-a3d7): klik in MAIN world.
 *
 * Laag 5 draait in ISOLATED world. Een `.click()` daar op een
 * `<a href="javascript:CookiesRefuse()">` doet in Chrome níets: de
 * javascript:-URL wordt in de wereld van de klikker geëvalueerd en daar
 * bestaat de paginafunctie niet (of de navigatie wordt stil geblokkeerd).
 * De knop werd dus wel herkend, de banner bleef staan. Het content script
 * markeert het element met `data-bb-click="<id>"`; hier klikken we het in
 * MAIN world opnieuw en halen de marker weg. Zelfde route als de
 * Autoconsent-eval-brug. `{ ok: false }` = geen scripting-API (MV2).
 */
async function clickInMainWorld(
  tabId: number,
  frameId: number,
  clickId: unknown,
): Promise<{ ok: boolean; clicked?: boolean }> {
  if (typeof clickId !== 'string' || !/^[a-z0-9]{4,16}$/.test(clickId)) return { ok: false };
  if (typeof chrome.scripting?.executeScript !== 'function') return { ok: false };
  try {
    const MAIN_WORLD: chrome.scripting.ExecutionWorld = 'MAIN';
    const results = await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      world: MAIN_WORLD,
      args: [clickId],
      func: (id: string) => {
        const el = document.querySelector<HTMLElement>(`[data-bb-click="${id}"]`);
        if (!el) return false;
        el.removeAttribute('data-bb-click');
        el.click();
        return true;
      },
    });
    return { ok: true, clicked: !!results?.[0]?.result };
  } catch {
    return { ok: false };
  }
}

/**
 * Korte oranje "✓" badge op het toolbar-icoon, ~900ms zichtbaar. UI-
 * feedback bij elke succesvol gekilde banner via autoclick. Per-tab
 * zodat een actie in tab A geen badge op tab B veroorzaakt.
 *
 * Voor TCF/CMP-spoof is geen badge nodig — die werken preventief, de
 * gebruiker ziet überhaupt geen banner. Alleen voor autoclick is een
 * "ja, we hebben net iets weggeklikt"-confirmatie behulpzaam.
 */
async function flashTabBadge(tabId: number): Promise<void> {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#E85A2C', tabId });
    await chrome.action.setBadgeText({ text: '✓', tabId });
    setTimeout(() => {
      // Tab kan ondertussen gesloten zijn → catch zonder logging.
      void chrome.action.setBadgeText({ text: '', tabId }).catch(() => {});
    }, 900);
  } catch {
    // setBadge* faalt soms op chrome:// of net-gesloten tabs — niet kritiek.
  }
}

/**
 * Persistente "🎉" badge (geen tabId → default voor alle tabs). Blijft
 * staan tot de popup geopend wordt en de celebration card gedismissed is.
 * Set bij elke nieuwe milestone-unlock, cleared via clearCelebrationBadge.
 *
 * v0.2.0: nieuw voor milestones-feature (#86).
 */
async function setCelebrationBadge(): Promise<void> {
  try {
    await chrome.action.setBadgeBackgroundColor({ color: '#E85A2C' });
    await chrome.action.setBadgeText({ text: '🎉' });
  } catch {
    // Niet kritiek.
  }
}

/**
 * Sync de persistent default badge naar aantal unlocked milestones (#85).
 * Toont een persistent rang-indicator in de toolbar — bv. "3" als drie van
 * de 7 milestones unlocked zijn. Leeg bij 0.
 *
 * Per-tab badge (✓-flash via flashTabBadge, of pending 🎉 celebration)
 * overruled deze default visueel tijdens hun lifespan. Na hun clear valt
 * de toolbar terug op deze base — een persistente "score" voor de user.
 */
async function syncRankBadge(): Promise<void> {
  try {
    const stats = await getStats();
    // Filter tegen MILESTONES zodat corrupte storage-IDs niet meetellen.
    const unlockedCount = MILESTONES.filter((m) =>
      stats.unlockedMilestones.includes(m.id),
    ).length;

    if (
      stats.pendingCelebrations.length > 0 ||
      stats.pendingReportFixed.length > 0
    ) {
      // Celebration heeft prioriteit. setCelebrationBadge zorgt voor 🎉.
      // Niet hier overschrijven (geldt ook voor "melding gekild"-cards).
      return;
    }

    await chrome.action.setBadgeBackgroundColor({ color: '#E85A2C' });
    await chrome.action.setBadgeText({
      text: unlockedCount > 0 ? String(unlockedCount) : '',
    });
  } catch {
    // Niet kritiek.
  }
}

/**
 * Verwerk een banner-blocked event: increment counter, flash per-tab badge,
 * en check of een milestone nét-nu unlockt → set persistent celebration badge.
 *
 * Background is de single source of truth voor storage-writes — content
 * scripts sturen alleen de message. Voorkomt race tussen popup-display en
 * achtergrond-detectie.
 */
// === TRACE PER TAB (v0.4.12) ===
// chrome.storage.session overleeft een slapende service worker; de Map vangt
// MV2-platforms zonder session-opslag. Niets hiervan raakt de schijf.
const traceMem = new Map<number, TabTrace>();
const sessionStore: chrome.storage.StorageArea | undefined = (() => {
  try {
    return chrome.storage.session;
  } catch {
    return undefined;
  }
})();
const traceKey = (tabId: number): string => `bbtrace:${tabId}`;

async function readTrace(tabId: number): Promise<TabTrace | null> {
  if (sessionStore) {
    try {
      const r = await sessionStore.get(traceKey(tabId));
      const v = r[traceKey(tabId)] as TabTrace | undefined;
      if (v) return v;
    } catch {
      // val terug op geheugen
    }
  }
  return traceMem.get(tabId) ?? null;
}

async function writeTrace(tabId: number, trace: TabTrace | null): Promise<void> {
  if (trace) traceMem.set(tabId, trace);
  else traceMem.delete(tabId);
  if (!sessionStore) return;
  try {
    if (trace) await sessionStore.set({ [traceKey(tabId)]: trace });
    else await sessionStore.remove(traceKey(tabId));
  } catch {
    // session-opslag vol of niet beschikbaar — de Map blijft werken
  }
}

// Stappen serieel verwerken, anders raken twee snelle berichten elkaars
// read-modify-write kwijt.
let traceQueue: Promise<void> = Promise.resolve();
/**
 * Nieuwe hoofdframe-navigatie: begin een lege trace voor deze tab.
 * Race: document_start-scripts (gpc/tcf) melden soms al vóórdat
 * tabs.onUpdated 'loading' binnenkomt. Een verse trace op dezelfde host die
 * jonger is dan anderhalve seconde laten we daarom staan — die hoort bij
 * déze navigatie. Een oudere trace (reload na een tijdje) wordt wél gewist.
 */
const TRACE_FRESH_MS = 1500;
function resetTrace(tabId: number, url: string | undefined): void {
  const host = url ? normalizeHost(url) : null;
  traceQueue = traceQueue
    .then(async () => {
      if (!host) {
        await writeTrace(tabId, null);
        return;
      }
      const existing = await readTrace(tabId);
      if (existing && existing.host === host && Date.now() - existing.startedAt < TRACE_FRESH_MS) return;
      await writeTrace(tabId, { host, startedAt: Date.now(), steps: [] });
    })
    .catch(() => {
      // trace is bijzaak
    });
}

function pushTrace(tabId: number, frameUrl: string | undefined, layer: TraceLayer, msg: string, t: number): void {
  traceQueue = traceQueue
    .then(async () => {
      let trace = await readTrace(tabId);
      const frameHost = frameUrl ? normalizeHost(frameUrl) : null;
      // Hoofdframe-stap vóór de 'loading'-melding van de tab, of met een
      // klok die terugspringt (nieuwe navigatie op dezelfde host): verse trace.
      const lastMain = trace ? [...trace.steps].reverse().find((s) => s.frame === 'main') : undefined;
      const isMainFrame = !!frameHost && (!trace || frameHost === trace.host);
      if (isMainFrame && frameHost && (!trace || (lastMain && t + 500 < lastMain.t))) {
        trace = { host: frameHost, startedAt: Date.now(), steps: [] };
      }
      if (!trace || trace.steps.length >= MAX_STEPS) return;
      let frame = 'main';
      if (frameHost && frameHost !== trace.host) frame = frameHost;
      trace.steps.push({ t: Math.max(0, Math.round(t)), layer, msg, frame });
      await writeTrace(tabId, trace);
    })
    .catch(() => {
      // trace is bijzaak
    });
}

async function handleBannerBlocked(
  tabId: number,
  hostname: string | null,
  platform?: string,
): Promise<void> {
  try {
    const stats = await incrementBlocked();
    await flashTabBadge(tabId);
    // v0.4.8: de host-app (iOS/macOS) mag weten dat het werkt. No-op buiten Safari.
    sendProofToHostApp(stats.blocked, hostname);

    // v0.4.0: leg vast wát er geweigerd werd — het bewijs achter de teller.
    // Faalt dit, dan mag de teller er niet onder lijden: eigen try/catch.
    if (hostname) {
      try {
        await recordActivity(hostname, 'refused', platform);
      } catch {
        // Activiteitenlijst is bijzaak; nooit de rest laten sneuvelen.
      }
    }

    const newlyUnlocked = computeNewUnlocks(stats);
    if (newlyUnlocked.length > 0) {
      await markUnlockedAndPending(newlyUnlocked.map((m) => m.id));
      await setCelebrationBadge();
    }

    // #reward-1: als dit een host is die de gebruiker ooit als kapot meldde,
    // is de melding nu "opgelost" — zet 'm klaar voor een celebration card.
    // Puur lokaal; markReportFixed is een no-op als de host niet gemeld was.
    if (hostname) {
      const { changed } = await markReportFixed(hostname);
      if (changed) await setCelebrationBadge();
    }
  } catch (err) {
    console.warn('[BannerBye] handleBannerBlocked failed:', err);
  }
}

/**
 * Update of de GPC declarativeNetRequest rule-set actief is.
 * Roep dit aan na elke settings-change die `enabled` raakt.
 */
async function syncGpcRuleset(enabled: boolean): Promise<void> {
  try {
    if (enabled) {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        enableRulesetIds: [GPC_RULESET_ID],
      });
    } else {
      await chrome.declarativeNetRequest.updateEnabledRulesets({
        disableRulesetIds: [GPC_RULESET_ID],
      });
    }
  } catch (err) {
    // Firefox kan kuren hebben met DNR — log maar crash niet.
    console.warn('[BannerBye] Could not toggle DNR ruleset:', err);
  }
}

export default defineBackground({
  // `persistent: false` is verplicht voor Safari op iOS/iPadOS — die ondersteunt
  // geen langlopende background pages. Onze code is event-driven (chrome.alarms,
  // chrome.runtime.onInstalled, chrome.storage.onChanged) dus event-page-stijl
  // is functioneel equivalent. Geen impact op Chrome MV3 (daar wordt 't sowieso
  // genegeerd — service worker is altijd non-persistent).
  persistent: false,
  type: 'module',

  main() {
  // === BOOT-TIME SYNC ===
  // onInstalled vuurt niet bij elke service-worker boot (alleen bij eerste
  // install, update of browser-update). Bij elke wake of bij refresh van
  // een unpacked dev-extensie runt main() wel. Dus we synchroniseren de
  // flag-setter scripts hier direct, idempotent. registerContentScripts
  // overschrijft bestaande scripts veilig (we unregisteren eerst).
  void (async () => {
    try {
      // v0.4.8: verlopen rem-pauzes vrijgeven vóór de flag-scripts worden
      // gesynct, zodat die hosts in dezelfde boot weer meedoen.
      await pruneStormPauses();
      const settings = await getSettings();
      await syncGpcRuleset(settings.enabled);
      await syncFlagSetterScripts(settings);
      await syncRankBadge();
      // v0.4.8: stand doorgeven aan de host-app, zodat die na een herstart
      // niet op de eerstvolgende banner hoeft te wachten. No-op buiten Safari.
      sendProofToHostApp((await getStats()).blocked, null);
    } catch (err) {
      console.warn('[BannerBye] boot sync failed:', err);
    }
  })();

  // === HERLAADREM (v0.4.8) ===
  // Telt hoofdframe-navigaties per tab en host. Boven de drempel gaat de
  // host op de gewone pauzelijst (zelfde pad als "Pause on this site");
  // storage.onChanged hieronder registreert dan de flag-scripts opnieuw,
  // zodat de eerstvolgende herlading zónder BannerBye loopt. Niets wordt
  // gemeld — de popup legt uit wat er gebeurde en biedt hervatten/melden.
  // Geheel in-memory; de service worker mag tussendoor slapen (dan begint
  // de telling opnieuw, wat alleen de reactietijd van de rem kost).
  const brake = new ReloadBrake();
  chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
    if (info.status !== 'loading') return;
    // v0.4.12: nieuwe paginalaad → verse trace voor deze tab.
    resetTrace(tabId, info.url ?? tab.url);
    const hit = brake.note(tabId, info.url ?? tab.url);
    if (!hit) return;
    void applyStormPause(hit.host, hit.loads).then((applied) => {
      if (applied) {
        pushTrace(tabId, undefined, 'brake', `reload brake: ${hit.loads} loads in a few seconds → paused here for this session`, 0);
        console.warn(
          `[BannerBye] ${hit.host} reloaded ${hit.loads}× in a few seconds — paused BannerBye there for this session.`,
        );
      }
    });
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    brake.forget(tabId);
    void writeTrace(tabId, null);
  });
  // Bij een browserstart: rem-pauzes ouder dan een uur loslaten (er kan
  // intussen een fix zijn uitgerold). Jongere blijven staan — wie herstartte
  // ómdat een pagina bleef herladen, moet niet meteen weer vastlopen.
  try {
    chrome.runtime.onStartup.addListener(() => {
      void pruneStormPauses({ minAgeMs: STORM_PAUSE_RESTART_MIN_AGE_MS });
    });
  } catch {
    // onStartup ontbreekt op sommige MV2-platforms — de TTL-prune in de
    // boot-sync dekt het dan.
  }

  // === REMOTE RULES (alarm-based) ===
  // Periodieke fetch van keyword-updates van bannerbye.com.
  scheduleRulesFetch();
  // v0.4.15: uurlijkse ticketcheck — "je melding is opgelost" zonder dat de
  // popup open hoeft (zie lib/tickets.ts).
  scheduleTicketCheck();
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (isRulesFetchAlarm(alarm)) {
      void fetchRemoteRules();
    }
    if (alarm.name === TICKET_ALARM_NAME) {
      void runTicketCheckFromBackground();
    }
  });

  // === BANNER-BLOCKED MESSAGES VAN CONTENT SCRIPTS ===
  // autoclick.content.ts stuurt {type: 'bb:banner-blocked'} na een
  // succesvolle click. Background increments counter, flasht tab-badge,
  // en checkt op nieuwe milestone-unlocks (zie #86).
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    // v0.4.2 (#170): eval-vraag van de Autoconsent-motor → MAIN-world
    // uitvoeren en het resultaat terugsturen. Enige async response in deze
    // listener; daarom `return true`.
    if (
      msg?.type === 'bb:autoconsent-eval' &&
      sender.tab?.id !== undefined &&
      typeof sender.frameId === 'number'
    ) {
      void evalAutoconsentSnippet(sender.tab.id, sender.frameId, msg.snippetId).then(
        (response) => {
          try {
            sendResponse(response);
          } catch {
            // Poort kan al dicht zijn (frame genavigeerd) — niet kritiek.
          }
        },
      );
      return true;
    }

    // v0.4.15: klik-verzoek voor een javascript:-anchor (zie clickInMainWorld).
    if (
      msg?.type === 'bb:main-click' &&
      sender.tab?.id !== undefined &&
      typeof sender.frameId === 'number'
    ) {
      void clickInMainWorld(sender.tab.id, sender.frameId, msg.clickId).then((response) => {
        try {
          sendResponse(response);
        } catch {
          // Poort dicht — niet kritiek.
        }
      });
      return true;
    }

    // v0.4.12: trace-stap van een content script (ISOLATED rechtstreeks, MAIN
    // via de bridge). Alleen met een echte tab-afzender; de popup telt niet.
    if (msg?.type === TRACE_EVENT && sender.tab?.id !== undefined && isTraceLayer(msg.layer)) {
      const text = cleanTraceMsg(msg.msg);
      if (text) {
        pushTrace(sender.tab.id, sender.url, msg.layer, text, typeof msg.t === 'number' ? msg.t : 0);
      }
    }

    // v0.4.12: de popup vraagt de trace van de actieve tab.
    if (msg?.type === 'bb:get-trace' && typeof msg.tabId === 'number') {
      void readTrace(msg.tabId).then((trace) => {
        try {
          sendResponse(trace);
        } catch {
          // popup al dicht
        }
      });
      return true;
    }

    if (msg?.type === 'bb:banner-blocked' && sender.tab?.id !== undefined) {
      // Hostname uit de tab-URL (voor #reward-1 melding-gekild-detectie).
      const host = sender.tab.url ? normalizeHost(sender.tab.url) : null;
      const platform =
        typeof msg.platform === 'string' ? msg.platform : undefined;
      // v0.4.19 — vraag-opnieuw-teller. Alleen als er een zichtbare banner
      // geweigerd werd: de TCF-laag weigert preventief bij elke lading, dat is
      // geen vraag van de site.
      if (host && platform !== 'IAB TCF') {
        recordReask(host).catch(() => {
          // bijzaak
        });
      }
      // v0.4.14 (raiplay.it): laag 5 meldt `alreadyCounted` als de TCF-laag
      // deze pagina al telde. Dan alleen het bewijs bijwerken (de klik is
      // het échte resultaat), niet nogmaals de teller/badge/mijlpalen.
      if (msg.alreadyCounted === true) {
        if (host) {
          recordActivity(host, 'refused', platform).catch(() => {
            // Activiteitenlijst is bijzaak.
          });
        }
      } else {
        void handleBannerBlocked(sender.tab.id, host, platform);
      }
      pushTrace(sender.tab.id, sender.url, 'result', `refused · ${platform ?? 'banner'}`, typeof msg.t === 'number' ? msg.t : 0);
    }

    // v0.4.0: autoclick meldt vanuit het hoofdframe dat er niets te weigeren
    // viel. Alleen een regel in de activiteitenlijst — geen teller, geen badge.
    // v0.4.19: de browser stuurt zelf GPC (gpc.content.ts → bridge). Alleen een
    // tijdstip voor de popup-uitleg; een vervalst event zet hooguit die vlag.
    if (msg?.type === 'bb:native-gpc') {
      void markNativeGpcSeen();
    }

    if (msg?.type === 'bb:no-banner' && sender.tab?.url) {
      const host = normalizeHost(sender.tab.url);
      if (host) void recordActivity(host, 'clean');
      if (sender.tab.id !== undefined) {
        pushTrace(sender.tab.id, sender.url, 'result', 'clean · nothing found to refuse', typeof msg.t === 'number' ? msg.t : 0);
      }
    }

    // v0.4.8 (issue #6): consent-or-pay-muur herkend (Sourcepoint-manager
    // zonder gratis weigerroute, zie autoconsent-layer.ts). Alleen een regel
    // in de activiteitenlijst — geen teller, geen badge, niets gemeld.
    if (msg?.type === 'bb:consent-wall' && sender.tab?.url) {
      const host = normalizeHost(sender.tab.url);
      if (host) void recordActivity(host, 'wall');
      if (sender.tab.id !== undefined) {
        pushTrace(sender.tab.id, sender.url, 'result', 'wall · consent-or-pay · nothing clicked', typeof msg.t === 'number' ? msg.t : 0);
      }
    }

    // v0.4.2 (#212): de Autoconsent-poortwachter (autoconsent.content.ts) heeft
    // vastgesteld dat dit frame een consent-frame kan zijn en vraagt om de
    // motor. Injecteer de ~800 KB engine alleen in dát frame — nooit via het
    // manifest in álle frames. Zie autoconsent-engine.content.ts.
    if (
      msg?.type === 'bb:autoconsent-inject' &&
      sender.tab?.id !== undefined &&
      typeof sender.frameId === 'number'
    ) {
      void injectAutoconsentEngine(sender.tab.id, sender.frameId);
    }
    return false; // Geen async response.
  });

  // === INSTALL / UPDATE ===
  // GpcRuleset + flag-setter sync gebeuren al in de boot-sync hierboven
  // (die altijd runt bij service-worker startup, ook bij install/update).
  // Hier alleen de install-specifieke dingen: install-marker + onboarding-tab.
  chrome.runtime.onInstalled.addListener(async (details) => {
    await markInstalled();
    const settings = await getSettings();

    // Direct fetch bij install — anders moet de gebruiker een dag wachten
    // op de eerste alarm-fire voor remote rules beschikbaar zijn.
    void fetchRemoteRules();

    // Alleen bij een eerste installatie: bij een update draaien de oude
    // scripts nog in open tabbladen en zou alles dubbel lopen.
    if (details.reason === 'install') {
      void injectIntoOpenTabs(settings).catch((err) => {
        console.warn('[BannerBye] open tabs skipped:', err);
      });
    }

    if (details.reason === 'install' && !settings.onboardingCompleted) {
      // Welkomst-tab eenmalig openen bij eerste install.
      // De onboarding zelf marked onboardingCompleted=true wanneer de
      // gebruiker de flow afmaakt of skipt — dan komt deze tab niet
      // terug bij volgende installs/updates.
      try {
        await chrome.tabs.create({
          url: chrome.runtime.getURL('onboarding.html'),
        });
      } catch (err) {
        console.warn('[BannerBye] Could not open onboarding tab:', err);
      }
    }
  });

  // === STARTUP ===
  // Browser-start triggert ook main() opnieuw, en daar zit al een
  // boot-sync. Deze listener is daardoor leeg, behouden voor toekomstige
  // startup-specifieke logica.

  // === SETTINGS-CHANGES VOLGEN ===
  // Bij elke pop-up actie (toggle of pause):
  //   1. Sync de GPC-header DNR-ruleset met de nieuwe enabled-waarde.
  //   2. Re-registreer de flag-setter content scripts zodat een volgende
  //      pagina-load de nieuwe state oppikt.
  chrome.storage.onChanged.addListener(async (changes, area) => {
    if (area === 'sync') {
      const newSettings = changes.settings?.newValue as SyncedSettings | undefined;
      if (!newSettings) return;
      // v0.4.8: hosts die van de pauzelijst af gaan (hervat door de
      // gebruiker of verlopen rem-pauze) mag de rem weer tellen.
      const oldSettings = changes.settings?.oldValue as SyncedSettings | undefined;
      const stillPaused = new Set(newSettings.pausedSites ?? []);
      for (const host of oldSettings?.pausedSites ?? []) {
        if (!stillPaused.has(host)) brake.release(host);
      }
      if (typeof newSettings.enabled === 'boolean') {
        await syncGpcRuleset(newSettings.enabled);
      }
      await syncFlagSetterScripts(newSettings);
    } else if (area === 'local') {
      // Stats kunnen veranderd zijn → re-sync rang-badge (#85).
      if (changes.stats || changes.celebrated) {
        await syncRankBadge();
      }
    }
  });
  },
});
