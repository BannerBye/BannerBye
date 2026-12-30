import assert from 'node:assert/strict';
import { matchesPattern, scriptsForOpenTab } from '../../src/lib/open-tabs.ts';

assert.equal(matchesPattern('<all_urls>', 'https://a.nl/x'), true);
assert.equal(matchesPattern('<all_urls>', 'chrome://settings'), false);
assert.equal(matchesPattern('*://*.exactonline.nl/*', 'https://start.exactonline.nl/a'), true);
assert.equal(matchesPattern('*://*.exactonline.nl/*', 'https://nepexactonline.nl/a'), false);
assert.equal(matchesPattern('*://*/*.pdf', 'https://a.nl/b/c.pdf'), true);
assert.equal(matchesPattern('*://*/*.pdf', 'https://a.nl/pdf'), false);
assert.equal(matchesPattern('https://_bb_runtime_only_.invalid/*', 'https://a.nl/'), false);

const scripts = [
  { matches: ['<all_urls>'], exclude_matches: ['*://*/*.pdf'], js: ['click.js'], all_frames: true, run_at: 'document_idle' },
  { matches: ['<all_urls>'], js: ['main.js'], world: 'MAIN', run_at: 'document_start' },
  { matches: ['https://_bb_runtime_only_.invalid/*'], js: ['engine.js'], run_at: 'document_start' },
  { matches: ['<all_urls>'], exclude_matches: ['*://*/*.pdf'], js: ['bridge.js'], run_at: 'document_start' },
];
assert.deepEqual(scriptsForOpenTab(scripts, 'https://a.nl/'), [
  { files: ['bridge.js'], allFrames: false },
  { files: ['click.js'], allFrames: true },
]);
assert.deepEqual(scriptsForOpenTab(scripts, 'https://a.nl/x.pdf'), []);
console.log('test-open-tabs: all checks passed');
