/**
 * Taalpakket-generator (dec 2026).
 *
 * WAAROM
 * Tot nu toe groeide de woordenlijst per melding: een taal kwam pas in de
 * bibliotheek als een gebruiker ertegenaan liep (Grieks sep, Russisch okt,
 * Italiaans nov, Pools dec — botland.com.pl had wel "odrzuć wszystkie" maar
 * geen "zapisz i zamknij"). Dit script bouwt in één keer voor alle talen de
 * gewone knopteksten op, uit drie bronnen:
 *   1. data/vendor-strings.json — de echte vertalingen van twee open-source
 *      cookiebanners (Klaro 0.7.21, tarteaucitron 1.39.0), geëxtraheerd als
 *      data (nooit hun code uitgevoerd). 37 talen.
 *   2. data/core.json — kernset per taal met de standaardteksten van de grote
 *      CMP's (OneTrust, Cookiebot, CookieScript, Didomi, Usercentrics,
 *      CookieYes, Complianz) en gangbare varianten. 47 talen.
 *   3. data/context.json — per taal het woord voor cookie/privacy, zodat
 *      opslaan-knoppen ook in die taal als "in een cookiebanner" tellen.
 *
 * VANGRAILS (het script faalt bij een overtreding)
 *   - Geen weiger- of opslaan-woord mag gelijk zijn aan een accepteer-woord,
 *     in welke taal dan ook (data/core.json accept + vendor accept).
 *   - Geen woord in twee lijsten; voorrang reject > ambiguous > stepInto.
 *   - Minimale lengte: 3 tekens (2 voor CJK/Thai).
 *   - Weigerwoorden die een accepteer-woord bevatten moeten ook een
 *     beperkend woord bevatten ("alleen", "only", "nur", "tylko", …) of op
 *     de allowlist staan.
 *
 * UITVOER
 *   src/lib/autoclick/langpack.generated.ts — gebundeld in de extensie.
 *   scripts/langpack/out/rules-additions.json — wat in rules.json erbij moet
 *   (alleen woorden die nog niet in de bundel van de laatste release staan).
 *
 *   node --experimental-strip-types scripts/langpack/build.ts [--check]
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  normalize,
  REJECT_KEYWORDS,
  AMBIGUOUS_REJECT_KEYWORDS,
  STEP_INTO_KEYWORDS,
  COOKIE_CONTEXT_WORDS,
} from '../../src/lib/autoclick/keywords.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');
const read = (f: string) => JSON.parse(readFileSync(join(here, 'data', f), 'utf8'));

type Bucket = 'reject' | 'ambiguous' | 'stepInto';
const core: Record<string, Record<string, string[]>> = read('core.json');
const vendor: Record<string, Record<string, Array<{ t: string; src: string }>>> = read('vendor-strings.json');
const context: Record<string, string[]> = read('context.json');
delete (core as Record<string, unknown>)._doc;

// Beperkende woorden: een weigerknop mag een accepteer-woord bevatten als hij
// tegelijk zegt dat het om "alleen noodzakelijk" of "zonder" gaat.
const RESTRICT = [
  'only', 'without', 'alleen', 'zonder', 'nur', 'ohne', 'seulement', 'uniquement', 'sans', 'solo', 'sólo',
  'sin', 'senza', 'apenas', 'somente', 'sem', 'tylko', 'bez', 'pouze', 'iba', 'len', 'samo', 'само',
  'doar', 'fără', 'csak', 'nélkül', 'μόνο', 'χωρίς', 'sadece', 'yalnızca', 'olmadan', 'etmeden', 'только', 'без',
  'лише', 'тільки', 'tik', 'nepriimant', 'tikai', 'bez piekrišanas', 'ainult', 'nõustumata', 'vain', 'hyväksymättä',
  'endast', 'bara', 'utan', 'kun', 'uden', 'aðeins', 'amháin', 'biss', 'només', 'sense', 'soilik', 'gabe', 'só', 'sen',
  'فقط', 'دون', 'בלבד', 'רק', 'ללא', 'のみ', '만', '仅', '僅', 'chỉ', 'hanya', 'tanpa', 'sahaja', 'เฉพาะ', 'केवल',
  'vetëm', 'nëmmen', 'nëmme', 'yn unig', 'не ', 'nie ', 'ne ', 'non ', 'not ', 'niet ', 'nicht ', 'nu ', 'nem ',
  'ei ', 'en ', 'no ', 'não ', 'ikke', 'inte', 'δεν', 'не', 'ні', 'لا', 'לא', 'しない', '않', '不', 'không', 'tidak',
  'ไม่', 'necessar', 'nezbytn', 'nevyhnutn', 'niezbędn', 'nujn', 'nužn', 'neophodn', 'необходим', 'necesar',
];
// Handmatig nagekeken (12 dec 2026): ontkenning zit in het woord zelf
// (ne-/nie-voorvoegsel, -miyorum, ekki, nuk, dis-, Hindi अ-).
const ALLOWLIST = new Set<string>([
  'nesouhlasím', 'nesúhlasím', 'kabul etmiyorum', 'nesutinku', 'nepiekrītu', 'ég samþykki ekki',
  'disagree', 'nuk pranoj', 'अस्वीकार करें', 'सभी अस्वीकार करें', 'सभी को अस्वीकार करें',
]);

const isCjk = (s: string) => /[぀-ヿ㐀-鿿가-힯฀-๿]/.test(s);
const stripGreek = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').normalize('NFC');

const errors: string[] = [];
const warn: string[] = [];

// Alle accepteer-woorden, taal-overstijgend.
const accept = new Set<string>();
for (const lang of Object.keys(core)) for (const a of core[lang].accept ?? []) accept.add(normalize(a));
for (const lang of Object.keys(vendor)) for (const a of vendor[lang].accept ?? []) accept.add(normalize(a.t));

const perLang: Record<string, Record<Bucket, Set<string>>> = {};
const sources: Record<string, string> = {};
const put = (lang: string, b: Bucket, raw: string, src: string) => {
  const n = normalize(raw);
  if (!n) return;
  const min = isCjk(n) ? 2 : 3;
  if ([...n].length < min) { warn.push(`te kort, overgeslagen: ${lang} ${b} "${n}"`); return; }
  if (b === 'reject' && [...n].length > 60) return;
  const L = (perLang[lang] ??= { reject: new Set(), ambiguous: new Set(), stepInto: new Set() });
  L[b].add(n);
  sources[`${lang}:${b}:${n}`] ??= src;
  if (lang === 'el') { const s = stripGreek(n); if (s !== n) L[b].add(s); }
};
for (const [lang, L] of Object.entries(core))
  for (const b of ['reject', 'ambiguous', 'stepInto'] as Bucket[]) for (const w of L[b] ?? []) put(lang, b, w, 'core');
// Vendor-uitzonderingen (handmatig nagekeken 12 dec 2026):
// - klaro.learnMore is in de meeste talen "Lees meer"/"Learn more" en kan naar
//   het privacybeleid navigeren; nooit als step-into gebruiken.
// - tekst met HTML-entiteiten en evident foute vertalingen ('挽救' = redden).
const VENDOR_SKIP_SRC = new Set(['klaro.learnMore']);
const VENDOR_SKIP_TEXT = new Set(['挽救']);
for (const [lang, L] of Object.entries(vendor))
  for (const b of ['reject', 'ambiguous', 'stepInto'] as Bucket[])
    for (const w of L[b] ?? []) {
      if (VENDOR_SKIP_SRC.has(w.src) || VENDOR_SKIP_TEXT.has(w.t) || w.t.includes('&')) continue;
      put(lang, b, w.t, w.src);
    }

// Globale lijsten + voorrang.
const all: Record<Bucket, Set<string>> = { reject: new Set(), ambiguous: new Set(), stepInto: new Set() };
for (const L of Object.values(perLang)) for (const b of Object.keys(all) as Bucket[]) for (const w of L[b]) all[b].add(w);
for (const w of all.reject) { all.ambiguous.delete(w); all.stepInto.delete(w); }
for (const w of all.ambiguous) all.stepInto.delete(w);

// Vangrail 1: nooit gelijk aan een accepteer-woord.
for (const b of ['reject', 'ambiguous'] as Bucket[])
  for (const w of all[b]) if (accept.has(w)) errors.push(`${b} "${w}" is ook een accepteer-woord`);
// Ook stepInto mag niet gelijk zijn aan accept (dan klikken we accepteren).
for (const w of all.stepInto) if (accept.has(w)) errors.push(`stepInto "${w}" is ook een accepteer-woord`);

// Vangrail 2: weigerwoord dat een accepteer-woord bevat, zonder beperking.
const acceptWords = [...accept].filter((a) => [...a].length >= 4);
for (const w of all.reject) {
  const hit = acceptWords.find((a) => w.includes(a));
  if (hit && !RESTRICT.some((r) => w.includes(r)) && !ALLOWLIST.has(w))
    errors.push(`reject "${w}" bevat accepteer-woord "${hit}" zonder beperkend woord`);
}

// Bestaande bundel: wat is echt nieuw?
const bundled = {
  reject: new Set(REJECT_KEYWORDS.map(normalize)),
  ambiguous: new Set(AMBIGUOUS_REJECT_KEYWORDS.map(normalize)),
  stepInto: new Set(STEP_INTO_KEYWORDS.map(normalize)),
};
// Vangrail 3: een nieuw woord mag niet in een andere bestaande lijst staan.
for (const b of Object.keys(all) as Bucket[])
  for (const w of all[b])
    for (const ob of Object.keys(bundled) as Bucket[])
      if (ob !== b && bundled[ob].has(w)) { all[b].delete(w); warn.push(`"${w}" staat al in bundel als ${ob}; niet ook als ${b}`); }

const ctx = new Set<string>();
for (const ws of Object.values(context)) for (const w of ws) { const n = w.toLowerCase(); if ([...n].length >= (isCjk(n) ? 2 : 4)) ctx.add(n); }
for (const w of COOKIE_CONTEXT_WORDS) ctx.delete(w);

if (errors.length) { console.error('VANGRAIL GESCHONDEN:\n' + errors.join('\n')); process.exit(1); }

const sorted = (s: Set<string>) => [...s].sort((a, b) => a.localeCompare(b));
const out = {
  reject: sorted(all.reject),
  ambiguous: sorted(all.ambiguous),
  stepInto: sorted(all.stepInto),
  context: sorted(ctx),
};
const fresh = {
  rejectKeywords: out.reject.filter((w) => !bundled.reject.has(w)),
  ambiguousKeywords: out.ambiguous.filter((w) => !bundled.ambiguous.has(w)),
  stepIntoKeywords: out.stepInto.filter((w) => !bundled.stepInto.has(w)),
  contextWords: out.context,
};
const langs = Object.keys(perLang).sort();
const summary =
  `${langs.length} talen · reject ${out.reject.length} (nieuw ${fresh.rejectKeywords.length}) · ` +
  `ambiguous ${out.ambiguous.length} (nieuw ${fresh.ambiguousKeywords.length}) · ` +
  `stepInto ${out.stepInto.length} (nieuw ${fresh.stepIntoKeywords.length}) · context ${out.context.length}`;

if (process.argv.includes('--check')) { console.log('OK — ' + summary); process.exit(0); }

const ts = `// GEGENEREERD door scripts/langpack/build.ts — niet met de hand bewerken.
// Bronnen: scripts/langpack/data/ (Klaro 0.7.21, tarteaucitron 1.39.0, kernset grote CMP's).
// ${summary}
// Talen: ${langs.join(' ')}

export const LANGPACK_REJECT: readonly string[] = ${JSON.stringify(out.reject, null, 0)};
export const LANGPACK_AMBIGUOUS: readonly string[] = ${JSON.stringify(out.ambiguous, null, 0)};
export const LANGPACK_STEP_INTO: readonly string[] = ${JSON.stringify(out.stepInto, null, 0)};
export const LANGPACK_CONTEXT: readonly string[] = ${JSON.stringify(out.context, null, 0)};
`;
writeFileSync(join(root, 'src/lib/autoclick/langpack.generated.ts'), ts);
mkdirSync(join(here, 'out'), { recursive: true });
writeFileSync(join(here, 'out', 'rules-additions.json'), JSON.stringify(fresh, null, 2) + '\n');
if (warn.length) console.log('Let op:\n' + warn.slice(0, 40).join('\n') + (warn.length > 40 ? `\n… +${warn.length - 40}` : ''));
console.log(summary);
