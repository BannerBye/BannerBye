/**
 * BannerBye — al geopende tabbladen direct na installatie meenemen.
 *
 * Chrome en Edge draaien content scripts uit het manifest alleen op pagina's
 * die ná de installatie laden. Wie BannerBye installeert terwijl er een
 * cookiebanner openstaat, zag dus niets gebeuren tot hij de pagina herlaadde
 * ("Does not work", 30 dec 2026, één ster). Hier zetten we dezelfde ISOLATED
 * scripts eenmalig in de tabbladen die al open staan. Firefox doet dit zelf.
 *
 * De MAIN-world lagen (GPC/TCF/CMP) blijven bewust weg: die moeten vóór de
 * scripts van de pagina draaien, en dat moment is hier al voorbij.
 */
import { isHostPaused } from './host.ts';

/** Chrome match pattern → hele URL. Genoeg voor de patronen in ons manifest. */
export function matchesPattern(pattern: string, url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
  if (pattern === '<all_urls>') return true;
  const m = /^(\*|https?):\/\/([^/]+)(\/.*)$/.exec(pattern);
  if (!m) return false;
  const [, scheme, host, path] = m as unknown as [string, string, string, string];
  if (scheme !== '*' && u.protocol !== `${scheme}:`) return false;
  if (host.startsWith('*.')) {
    const base = host.slice(2);
    if (u.hostname !== base && !u.hostname.endsWith(`.${base}`)) return false;
  } else if (host !== '*' && u.hostname !== host) {
    return false;
  }
  const re = path.split('*').map((s) => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*');
  return new RegExp(`^${re}$`).test(u.pathname + u.search);
}

interface ManifestScript {
  matches?: string[];
  exclude_matches?: string[];
  js?: string[];
  all_frames?: boolean;
  run_at?: string;
  world?: string;
}

/** Welke manifest-scripts horen in een al geopende pagina, in laadvolgorde. */
export function scriptsForOpenTab(
  scripts: ManifestScript[],
  url: string,
): { files: string[]; allFrames: boolean }[] {
  return scripts
    .filter((s) => s.world !== 'MAIN' && (s.js?.length ?? 0) > 0)
    .filter((s) => (s.matches ?? []).some((p) => matchesPattern(p, url)))
    .filter((s) => !(s.exclude_matches ?? []).some((p) => matchesPattern(p, url)))
    .sort((a, b) => Number(b.run_at === 'document_start') - Number(a.run_at === 'document_start'))
    .map((s) => ({ files: s.js as string[], allFrames: s.all_frames === true }));
}

export async function injectIntoOpenTabs(settings: {
  enabled: boolean;
  pausedSites?: string[];
}): Promise<void> {
  if (!settings.enabled) return;
  const manifest = chrome.runtime.getManifest();
  // MV2 (Firefox, Safari-wrapper): buiten scope, zie bovenaan.
  if (manifest.manifest_version !== 3 || typeof chrome.scripting?.executeScript !== 'function') return;
  const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
  await Promise.all(
    tabs.map(async (tab) => {
      // Slapende tabbladen laden vanzelf opnieuw zodra je ze opent.
      if (tab.id === undefined || !tab.url || tab.discarded) return;
      if (isHostPaused(tab.url, settings.pausedSites ?? [])) return;
      for (const s of scriptsForOpenTab(manifest.content_scripts as ManifestScript[], tab.url)) {
        try {
          await chrome.scripting.executeScript({
            target: { tabId: tab.id, allFrames: s.allFrames },
            files: s.files,
          });
        } catch {
          // Webwinkel van de browser, foutpagina of net gesloten tab.
        }
      }
    }),
  );
}
