/**
 * Wix-handler (v0.4.21) — de ingebouwde cookiebanner van Wix-sites.
 *
 * Waarom een eigen handler: de Wix-banner heeft op de eerste laag alleen
 * "Instellingen" / "Accepteren" / X, in de taal van de site. Weigeren kan
 * alleen via het instellingenpaneel en "Opslaan". Dat lukte laag 5 per taal
 * (altrosonno.it, ticket t285-471h: Italiaans "Impostazioni"). Wix heeft
 * daarnaast een publieke JS-API die in elke taal hetzelfde is:
 *
 *   window.consentPolicyManager.getCurrentConsentPolicy()
 *     → { defaultPolicy: true, policy: {...alles true} }  zolang er niets
 *       gekozen is; defaultPolicy: false zodra er een keuze is opgeslagen.
 *   window.consentPolicyManager.setConsentPolicy({ essential, functional,
 *     analytics, advertising, dataToThirdParty })
 *
 * Gemeten op altrosonno.it (29 nov 2026): setConsentPolicy met alles uit
 * schrijft de cookie `consent-policy` = {"ess":1,"func":0,"anl":0,"adv":0,
 * "dt3":0}. Dat is zelfs strenger dan "Opslaan" in het paneel, dat dt3 op 1
 * laat staan. De banner zelf luistert niet naar de API en blijft staan; de
 * X (data-hook="consent-banner-close-button") sluit hem daarna zonder iets
 * te veranderen. Na herladen blijft de banner weg.
 *
 * Alleen als defaultPolicy nog true is: een bezoeker die zelf al iets koos,
 * laten we met rust.
 */

import type { CmpHandler } from './types.ts';

interface WixConsentPolicy {
  defaultPolicy?: boolean;
  policy?: Record<string, boolean>;
}

interface WixConsentPolicyManager {
  getCurrentConsentPolicy?: () => WixConsentPolicy;
  setConsentPolicy?: (policy: Record<string, boolean>) => unknown;
}

declare global {
  interface Window {
    consentPolicyManager?: WixConsentPolicyManager;
  }
}

const CLOSE_SELECTOR = '[data-hook="consent-banner-close-button"]';
const CLOSE_WAIT_MS = 8000;
const POLL_MS = 100;

function manager(): WixConsentPolicyManager | null {
  const m = window.consentPolicyManager;
  if (!m || typeof m.getCurrentConsentPolicy !== 'function' || typeof m.setConsentPolicy !== 'function') {
    return null;
  }
  return m;
}

function noChoiceYet(m: WixConsentPolicyManager): boolean {
  try {
    return m.getCurrentConsentPolicy?.()?.defaultPolicy === true;
  } catch {
    return false;
  }
}

function visible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

export const wixHandler: CmpHandler = {
  name: 'wix',

  detect() {
    const m = manager();
    return !!m && noChoiceYet(m);
  },

  async apply() {
    const m = manager();
    if (!m || !noChoiceYet(m)) return;
    try {
      await m.setConsentPolicy?.({
        essential: true,
        functional: false,
        analytics: false,
        advertising: false,
        dataToThirdParty: false,
      });
    } catch (err) {
      console.warn('[BannerBye] Wix setConsentPolicy failed:', err);
      return;
    }

    // De banner hoort de API niet; sluiten via z'n eigen X. De keuze staat
    // al vast, dus de X verandert niets aan de toestemming.
    const start = Date.now();
    while (Date.now() - start < CLOSE_WAIT_MS) {
      const close = document.querySelector(CLOSE_SELECTOR);
      if (visible(close)) {
        close.click();
        return;
      }
      await new Promise<void>((r) => window.setTimeout(r, POLL_MS));
    }
  },
};
