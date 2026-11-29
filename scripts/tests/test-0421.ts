/**
 * v0.4.21 — offline tests: taalonafhankelijke instellingen/opslaan-hints,
 * accept-vangrail voor de vormherkenning, geoogste knopteksten.
 *   node --experimental-strip-types scripts/tests/test-0421.ts
 */
import assert from 'node:assert/strict';
import {
  isStepIntoAttributeHint,
  isSaveAttributeHint,
  looksLikeAcceptText,
  isRejectText,
  isAmbiguousRejectText,
  isStepIntoText,
} from '../../src/lib/autoclick/keywords.ts';

/** Zelfde splitsing als finder.ts readAttributeTokens(). */
function tok(attr: string): [string[], string] {
  const tokens = attr
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter(Boolean);
  return [tokens, attr.toLowerCase()];
}

// Wix (altrosonno.it): de twee knoppen die het verschil maken.
assert.equal(isStepIntoAttributeHint(...tok('consent-banner-settings-button')), true);
assert.equal(isSaveAttributeHint(...tok('consent-banner-settings-save-button')), true);
assert.equal(isStepIntoAttributeHint(...tok('consent-banner-settings-save-button')), false, 'save gaat voor');
// Andere gangbare vormen.
for (const a of ['cookie-preferences-btn', 'cmplz-manage-options cmplz-btn', 'ot-pc-settings', 'btnCookieSettings', 'manageCookies', 'js-cookie-settings']) {
  assert.equal(isStepIntoAttributeHint(...tok(a)), true, a);
}
for (const a of ['save-preferences', 'cky-btn-preferences-save', 'consent-save', 'confirmChoices', 'cookie-save-btn']) {
  assert.equal(isSaveAttributeHint(...tok(a)), true, a);
}
// Zonder cookiecontext is "settings"/"save" geen hint (account-instellingen, formulieren).
for (const a of ['account-settings', 'nav-settings', 'user-preferences']) {
  assert.equal(isStepIntoAttributeHint(...tok(a)), false, a);
}
for (const a of ['save-button', 'form-submit', 'btn-confirm']) {
  assert.equal(isSaveAttributeHint(...tok(a)), false, a);
}
// Wix' accepteerknop heet "apply" — nooit opslaan (v0.4.21-regressie).
assert.equal(isSaveAttributeHint(...tok('consent-banner-apply-button')), false);
assert.equal(isStepIntoAttributeHint(...tok('consent-banner-apply-button')), false);
for (const a of ['cookie-confirm-all', 'consent-save-all']) {
  assert.equal(isSaveAttributeHint(...tok(a)), false, a);
}
// Accepteren, sluiten of weigeren is nooit instellingen of opslaan.
for (const a of ['consent-accept-all', 'cookie-allow-all', 'consent-banner-close-button', 'cookie-reject-settings']) {
  assert.equal(isStepIntoAttributeHint(...tok(a)), false, a);
  assert.equal(isSaveAttributeHint(...tok(a)), false, a);
}

// Accept-vangrail (alleen als uitsluiting): ruim, in veel talen.
for (const t of ['Accetta', 'Alle akzeptieren', 'Tout accepter', 'Aceptar todo', 'Akkoord', 'OK', 'Принять все', 'すべてに同意', '모두 동의', 'Zgadzam się', 'Elfogadom']) {
  assert.equal(looksLikeAcceptText(t), true, t);
}
for (const t of ['Salva', 'Opslaan', 'Speichern', 'Cookies', 'Bookmark', 'Konservi']) {
  assert.equal(looksLikeAcceptText(t), false, t);
}

// Geoogste teksten (Klaro, tarteaucitron.js, cookieconsent).
for (const t of ['Ich lehne ab', 'Weiger alle cookies', 'Rifiuta tutti i cookie', 'Odmítnout všechny cookies', '모두 거부', 'Tout rejeter']) {
  assert.equal(isRejectText(t), true, t);
}
// Losse werkwoorden alleen binnen een banner (ambigue lijst), niet overal.
for (const t of ['Afvis', 'Recusar', 'Kaydet', 'Zapisz', 'Spara', '保存']) {
  assert.equal(isRejectText(t), false, t);
  assert.equal(isAmbiguousRejectText(t), true, t);
}
for (const t of ['Laat me kiezen', 'Personalisieren', 'Einstellungen verwalten', 'Gérer les préférences', 'Beállítások']) {
  assert.equal(isStepIntoText(t), true, t);
}
// "Meer informatie" is bewust geen instellingenknop (privacylinks).
for (const t of ['Läs mer', 'Lue lisää', 'Daha fazla bilgi']) {
  assert.equal(isStepIntoText(t), false, t);
}

console.log('test-0421: all checks passed');
