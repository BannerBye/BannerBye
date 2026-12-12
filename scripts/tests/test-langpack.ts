/**
 * Taalpakket (dec 2026) — steekproef per taal: weigerknoppen worden herkend,
 * accepteer-knoppen nooit. Draai na elke `scripts/langpack/build.ts`.
 *   node --experimental-strip-types scripts/tests/test-langpack.ts
 */
import assert from 'node:assert/strict';
import { isRejectText, isAmbiguousRejectText, isStepIntoText, hasCookieContext } from '../../src/lib/autoclick/keywords.ts';

const reject: Record<string, string[]> = {
  pl: ['Odrzuć wszystkie', 'Tylko niezbędne', 'Odrzuć'],
  cs: ['Odmítnout vše', 'Pouze nezbytné'],
  sk: ['Odmietnuť všetko'],
  hu: ['Összes elutasítása', 'Csak a szükségesek'],
  ro: ['Respinge tot', 'Respinge toate'],
  bg: ['Отхвърли всички'],
  hr: ['Odbij sve'],
  sl: ['Zavrni vse'],
  tr: ['Tümünü reddet', 'Sadece gerekli'],
  uk: ['Відхилити все'],
  lt: ['Atmesti visus'],
  lv: ['Noraidīt visu'],
  et: ['Keeldu kõigist'],
  fi: ['Hylkää kaikki'],
  sv: ['Avvisa alla', 'Endast nödvändiga'],
  da: ['Afvis alle'],
  nb: ['Avvis alle'],
  pt: ['Rejeitar todos', 'Recusar'],
  ca: ['Rebutjar totes'],
  ja: ['すべて拒否'],
  ko: ['모두 거부'],
  zh: ['全部拒绝', '拒絕全部'],
  ar: ['رفض الكل'],
  he: ['דחה הכל'],
  vi: ['Từ chối tất cả'],
  id: ['Tolak semua'],
};
const accept = [
  'Zaakceptuj wszystkie', 'Akceptuj wszystkie', 'Přijmout vše', 'Összes elfogadása', 'Acceptă toate',
  'Tümünü kabul et', 'Hyväksy kaikki', 'Acceptera alla', 'Godta alle', 'Aceitar todos', 'Accetta tutto',
  'すべて同意', '모두 동의', '全部接受', 'قبول الكل', 'Chấp nhận tất cả', 'Terima semua', 'Zezwól na wybór',
  'Allow selection', 'Accept all', 'Alles accepteren', 'Alle akzeptieren', 'OK', 'Zamknij',
];
for (const [lang, ts] of Object.entries(reject))
  for (const t of ts) assert.equal(isRejectText(t), true, `${lang}: "${t}" moet weigeren`);
for (const t of accept) {
  assert.equal(isRejectText(t), false, `"${t}" is accepteren, nooit weigeren`);
  assert.equal(isAmbiguousRejectText(t), false, `"${t}" is accepteren, nooit opslaan`);
  assert.equal(isStepIntoText(t), false, `"${t}" is accepteren, nooit step-into`);
}
for (const t of ['Zapisz i zamknij', 'Uložit nastavení', 'Mentés', 'Spara', 'Salvează setările', '保存设置'])
  assert.equal(isAmbiguousRejectText(t), true, `"${t}" is opslaan`);
for (const t of ['Ustawienia plików cookie', 'Nastavení cookies', 'Çerez ayarları', 'Cookie-Einstellungen'])
  assert.equal(isStepIntoText(t), true, `"${t}" is step-into`);
for (const t of ['Ta strona używa ciasteczek', 'Tämä sivusto käyttää evästeitä', 'Bu site çerez kullanır'])
  assert.equal(hasCookieContext(t), true, `"${t}" is cookie-context`);
console.log('test-langpack: all checks passed');
