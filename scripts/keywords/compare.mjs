import * as K from '../../src/lib/autoclick/keywords.ts';
import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync(process.argv[2] || 'cand.json','utf8'));
const acceptSet = new Set(Object.keys(c.accept));
const out = {reject:[], step:[], save:[]};
for (const [t,src] of Object.entries(c.reject)) { if (K.isRejectText(t)) continue; out.reject.push([t, K.looksLikeAcceptText(t), acceptSet.has(t), src.join(',')]); }
for (const [t,src] of Object.entries(c.step)) { if (K.isStepIntoText(t)) continue; out.step.push([t, K.looksLikeAcceptText(t), acceptSet.has(t), src.join(',')]); }
for (const [t,src] of Object.entries(c.save)) { if (K.isAmbiguousRejectText(t) || K.isRejectText(t)) continue; out.save.push([t, K.looksLikeAcceptText(t), acceptSet.has(t), src.join(',')]); }
for (const k of Object.keys(out)) { console.log('== '+k+' ('+out[k].length+' nieuw)'); for (const r of out[k]) console.log(JSON.stringify(r)); }
