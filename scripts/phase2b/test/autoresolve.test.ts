/**
 * Regels uit autoresolve.ts (pijplijn v4, stap 1). Elk geval is een echte
 * melding die tot nu toe bij Robin belandde.
 * Draaien: node --experimental-strip-types --test scripts/phase2b/test/
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  isNotAWebsite,
  maskedPathCandidates,
  isExpanderLabel,
  isUnsafeToClick,
  hasPayWord,
  routeInLayer,
  decideAutoClose,
  type Exploration,
} from '../autoresolve.ts';

test('newtab (23 nov) en andere browserpagina\'s zijn geen website', () => {
  for (const h of ['newtab', 'extensions', 'NewTab', 'gjeafgcfhehafjioplpjkocbglmhhbfg', 'localhostje']) {
    assert.equal(isNotAWebsite(h), true, h);
  }
  for (const h of ['de.pons.com', 'play3.de', 'x.com', 'claude.ai']) {
    assert.equal(isNotAWebsite(h), false, h);
  }
});

test('de.pons.com (22 nov): gemaskeerd segment wordt ingevuld met segmenten van de site', () => {
  const c = maskedPathCandidates('/*/deutsch-englisch/Betriebssystem', ['übersetzung', 'verbtabellen']);
  assert.equal(c[0], '/übersetzung/deutsch-englisch/Betriebssystem');
  assert.ok(c.includes('/deutsch-englisch/Betriebssystem'), 'laatste redmiddel: sterretje weglaten');
  assert.deepEqual(maskedPathCandidates('/geen/ster', ['x']), ['/geen/ster']);
});

test('expanders: instellingen en uitleg wel, accepteren/betalen/weigeren nooit', () => {
  for (const t of ['Privatsphäre-Einstellungen', 'Scopri di più', 'Cookie Einstellungen', 'More options', 'Gestisci le preferenze', 'Details anzeigen']) {
    assert.equal(isExpanderLabel(t), true, t);
  }
  for (const t of ['Akzeptieren und weiter', 'Accetta i consensi', 'Rifiuta e Sostienici', 'Jetzt abonnieren', 'Alle Cookies akzeptieren', 'Alles ablehnen', 'Melde dich hier an.', 'OK']) {
    assert.equal(isExpanderLabel(t), false, t);
    assert.equal(isUnsafeToClick(t), true, t);
  }
});

test('betaalwoorden: echte betaalknoppen wel, toevalstreffers niet', () => {
  for (const t of ['Jetzt abonnieren', 'Rifiuta e Sostienici', 'Abonneren voor €3,99/maand', 'Mit contentpass', 'PONS Pur', 'Subscribe']) {
    assert.equal(hasPayWord(t), true, t);
  }
  for (const t of ['Display settings', 'Purposes', 'Show purposes', 'Ablehnen', 'Einstellungen']) {
    assert.equal(hasPayWord(t), false, t);
  }
});

test('route in een laag: weigerknop, of opslaan met alles uit', () => {
  assert.equal(routeInLayer({ labels: ['Alle akzeptieren', 'Alle ablehnen'], togglesEnabled: 0, togglesOn: 0 }).found, true);
  // sslplus.de: paneel met drie schakelaars uit en "Einstellungen Speichern".
  assert.equal(routeInLayer({ labels: ['Einstellungen Speichern', 'Alle Cookies akzeptieren'], togglesEnabled: 3, togglesOn: 0 }).found, true);
  // Opslaan terwijl schakelaars aan staan: geen route (zou toestemming opslaan).
  assert.equal(routeInLayer({ labels: ['Einstellungen Speichern'], togglesEnabled: 3, togglesOn: 3 }).found, false);
  // ilfattoquotidiano.it: alleen accepteren of abonneren.
  assert.equal(routeInLayer({ labels: ['Accetta i consensi', 'Rifiuta e Sostienici', 'Già abbonato? Accedi', 'Scopri di più'], togglesEnabled: 0, togglesOn: 0 }).found, false);
});

const wallExplored: Exploration = {
  ran: true,
  route: { found: false },
  labels: ['Accetta i consensi', 'Rifiuta e Sostienici', 'Già abbonato? Accedi', 'Scopri di più'],
  tried: [{ label: 'Scopri di più', ok: true }],
  complete: true,
  payLabels: ['Rifiuta e Sostienici', 'Già abbonato? Accedi'],
};

test('ilfattoquotidiano.it (30 nov): volledig verkend + tweede controle none → sluiten', () => {
  const d = decideAutoClose({ claimed: 'wall', exploration: wallExplored, secondCheck: 'none', loop: false });
  assert.equal(d.close, true);
});

test('twijfel sluit nooit', () => {
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: wallExplored, secondCheck: 'unsure', loop: false }).close, false);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: wallExplored, secondCheck: 'found', loop: false }).close, false);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: wallExplored, secondCheck: 'none', loop: true }).close, false);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: { ...wallExplored, complete: false }, secondCheck: 'none', loop: false }).close, false);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: { ...wallExplored, ran: false, error: 'timeout' }, secondCheck: 'none', loop: false }).close, false);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: { ...wallExplored, route: { found: true, label: 'Alle ablehnen', why: 'weigerknop' } }, secondCheck: 'none', loop: false }).close, false);
});

test('betaalmuur zonder zichtbare betaalknop sluit niet', () => {
  const d = decideAutoClose({ claimed: 'wall', exploration: { ...wallExplored, payLabels: [] }, secondCheck: 'none', loop: false });
  assert.equal(d.close, false);
});

test('mocospace.com: accept-only zonder betaalknop mag wel sluiten', () => {
  const ex: Exploration = { ran: true, route: { found: false }, labels: ['Got it!'], tried: [], complete: true, payLabels: [] };
  assert.equal(decideAutoClose({ claimed: 'accept_only', exploration: ex, secondCheck: 'none', loop: false }).close, true);
});

test('heise-patroon: weigeren in het paneel, muur blijft staan → bevestigde muur', () => {
  const ex: Exploration = { ...wallExplored, route: { found: true, label: 'Alles ablehnen', why: 'weigerknop' }, probe: 'wall_remains' };
  // De tweede controle ziet de weigerknop en zegt 'found'; de proef bewijst dat die niet naar de site leidt.
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: ex, secondCheck: 'found', loop: false }).close, true);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: ex, secondCheck: 'unsure', loop: false }).close, false);
  assert.equal(decideAutoClose({ claimed: 'wall', exploration: ex, secondCheck: 'none', loop: true }).close, false);
});

test('weigeren werkt (banner weg) → nooit sluiten, dat is werk voor BannerBye', () => {
  const ex: Exploration = { ...wallExplored, route: { found: true, label: 'Rifiuta tutto', why: 'weigerknop' }, probe: 'gone' };
  const d = decideAutoClose({ claimed: 'wall', exploration: ex, secondCheck: 'found', loop: false });
  assert.equal(d.close, false);
  assert.match(d.reason, /BannerBye zou dit zelf moeten kunnen/);
});
