/**
 * Shopify-handler (v0.4.21) — de ingebouwde privacybanner van Shopify-winkels
 * (#shopify-pc__banner).
 *
 * De standaardbanner heeft een weigerknop met een Engelse id
 * (`shopify-pc__banner__btn-decline`) die laag 5 al in elke taal vindt
 * (PASS ATTR). Deze handler is het vangnet voor winkels die de weigerknop
 * hebben weggehaald en alleen "Accepteren" + "Voorkeuren beheren" tonen.
 *
 * Publieke API (Shopify Customer Privacy API):
 *   window.Shopify.customerPrivacy.setTrackingConsent(
 *     { analytics, marketing, preferences, sale_of_data }, callback)
 *
 * Gemeten op allbirds.eu (29 nov 2026): na de aanroep geeft
 * currentVisitorConsent() overal "no" en is de banner na herladen weg. Op de
 * huidige pagina luistert de banner niet; we verbergen hem dan zelf. Dat is
 * hier geen cosmetica: de weigering is op dat moment echt opgeslagen.
 */

import type { CmpHandler } from './types.ts';

interface ShopifyCustomerPrivacy {
  setTrackingConsent?: (consent: Record<string, boolean>, cb: (err?: unknown) => void) => void;
  shouldShowBanner?: () => boolean;
  currentVisitorConsent?: () => Record<string, string>;
}

declare global {
  interface Window {
    Shopify?: { customerPrivacy?: ShopifyCustomerPrivacy };
  }
}

const BANNER = '#shopify-pc__banner';
const DECLINE = '#shopify-pc__banner__btn-decline';
const CALLBACK_TIMEOUT_MS = 5000;

function visible(el: Element | null): el is HTMLElement {
  if (!(el instanceof HTMLElement)) return false;
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function api(): ShopifyCustomerPrivacy | null {
  const cp = window.Shopify?.customerPrivacy;
  return cp && typeof cp.setTrackingConsent === 'function' ? cp : null;
}

export const shopifyHandler: CmpHandler = {
  name: 'shopify',

  detect() {
    if (!api()) return false;
    if (!visible(document.querySelector(BANNER))) return false;
    // Weigerknop aanwezig → laag 5 doet het, met de gewone verificatie.
    if (visible(document.querySelector(DECLINE))) return false;
    return true;
  },

  async apply() {
    const cp = api();
    if (!cp) return;
    const ok = await new Promise<boolean>((resolve) => {
      const t = window.setTimeout(() => resolve(false), CALLBACK_TIMEOUT_MS);
      try {
        cp.setTrackingConsent?.(
          { analytics: false, marketing: false, preferences: false, sale_of_data: false },
          (err) => {
            window.clearTimeout(t);
            resolve(!err);
          },
        );
      } catch (err) {
        window.clearTimeout(t);
        console.warn('[BannerBye] Shopify setTrackingConsent failed:', err);
        resolve(false);
      }
    });
    if (!ok) return;
    // Alleen verbergen als de API bevestigt dat er nu echt geweigerd is.
    const state = cp.currentVisitorConsent?.();
    if (state && Object.values(state).some((v) => v === 'yes')) return;
    const banner = document.querySelector(BANNER);
    if (banner instanceof HTMLElement) {
      banner.setAttribute('hidden', '');
      banner.style.setProperty('display', 'none', 'important');
    }
  },
};
