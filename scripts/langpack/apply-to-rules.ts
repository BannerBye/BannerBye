/**
 * Zet het taalpakket in de landing-`rules.json` — zonder PR (Robin, 12 dec 2026:
 * uitbreidingen van het taalpakket uit dezelfde bronnen mogen automatisch live,
 * mits de controles groen zijn).
 *
 * Waarom dit geen gat is in security-fix #1 (16 sep): die regel gaat over
 * woorden die uit een gebruikersmelding komen. Het taalpakket komt uitsluitend
 * uit scripts/langpack/data/ op main (vendorvertalingen + kernset) en door de
 * vangrails van build.ts. Meldingen schrijven daar nooit in.
 *
 * Dit script controleert zelf nog eens dat de wijziging aan rules.json
 * PUUR ADDITIEF is en alleen taalpakket-woorden bevat:
 *   - alleen rejectKeywords/ambiguousKeywords/stepIntoKeywords/contextWords
 *     krijgen woorden erbij, er verdwijnt niets;
 *   - elk toegevoegd woord staat in out/rules-additions.json;
 *   - geen toegevoegd woord staat al in een andere lijst van rules.json;
 *   - hostRules, rejectPhrases, objectKeywords, attribuut-hints en version
 *     blijven byte-voor-byte gelijk.
 * Faalt één controle, dan schrijft het niets en eindigt met code 1.
 *
 *   node --experimental-strip-types scripts/langpack/apply-to-rules.ts <pad/naar/rules.json>
 * Uitvoer op stdout: aantal toegevoegde woorden per lijst ("0" = niets te doen).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const rulesPath = process.argv[2];
if (!rulesPath) { console.error('gebruik: apply-to-rules.ts <rules.json>'); process.exit(2); }

type Lists = Record<string, string[]>;
const additions: Lists = JSON.parse(readFileSync(join(here, 'out', 'rules-additions.json'), 'utf8'));
const raw = readFileSync(rulesPath, 'utf8');
const before = JSON.parse(raw);
const after = JSON.parse(raw);

const KEYS = ['rejectKeywords', 'ambiguousKeywords', 'stepIntoKeywords', 'contextWords'] as const;
const WORD_KEYS = ['rejectKeywords', 'ambiguousKeywords', 'stepIntoKeywords'] as const;
const ac = (after.autoclick ??= {});
const low = (a: unknown) => new Set(((a as string[]) ?? []).map((w) => w.toLowerCase()));

const added: Record<string, string[]> = {};
for (const k of KEYS) {
  const cur = (ac[k] ??= []) as string[];
  const have = low(cur);
  const elsewhere = new Set<string>();
  if ((WORD_KEYS as readonly string[]).includes(k))
    for (const o of WORD_KEYS) if (o !== k) for (const w of low(ac[o])) elsewhere.add(w);
  added[k] = (additions[k] ?? []).filter((w) => !have.has(w) && !elsewhere.has(w));
  cur.push(...added[k]);
}

// ── Controles op het eindresultaat ───────────────────────────────────────────
const fail = (m: string) => { console.error('CONTROLE MISLUKT: ' + m); process.exit(1); };
const pack = new Set(Object.values(additions).flat());
for (const k of KEYS) {
  const b = (before.autoclick?.[k] ?? []) as string[];
  const a = ac[k] as string[];
  if (a.slice(0, b.length).join('\u0000') !== b.join('\u0000')) fail(`${k}: bestaande woorden gewijzigd of verwijderd`);
  for (const w of a.slice(b.length)) if (!pack.has(w)) fail(`${k}: "${w}" komt niet uit het taalpakket`);
}
for (const k of WORD_KEYS)
  for (const w of ac[k] as string[])
    for (const o of WORD_KEYS) if (o !== k && low(ac[o]).has(w.toLowerCase())) fail(`"${w}" staat in ${k} én ${o}`);
const strip = (r: Record<string, unknown>) => {
  const c = JSON.parse(JSON.stringify(r));
  delete c.updatedAt;
  for (const k of KEYS) if (c.autoclick) delete c.autoclick[k];
  return JSON.stringify(c);
};
if (strip(before) !== strip(after)) fail('andere velden dan de vier taalpakket-lijsten zijn gewijzigd');

const total = Object.values(added).reduce((n, a) => n + a.length, 0);
if (total > 0) {
  after.updatedAt = new Date().toISOString();
  writeFileSync(rulesPath, JSON.stringify(after, null, 2) + '\n');
}
console.log(KEYS.map((k) => `${k} +${added[k].length}`).join(' · '));
console.log(String(total));
