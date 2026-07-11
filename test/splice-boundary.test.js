#!/usr/bin/env node
/**
 * Stress harness for the rendered-map splice fallback.
 *
 * Imports shared helpers from src/lib/splice.js (same module the userscript
 * loads via @require). Covers selections that cross markdown-syntax
 * boundaries (into/out of *emphasis*), which diverge between rendered
 * innerText and raw textarea.value.
 *
 * Run: node test/splice-boundary.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const {
  spliceIntoSource,
  buildRenderedMap,
} = require('../src/lib/splice.js');

// ---------------------------------------------------------------------------
// Cases
// ---------------------------------------------------------------------------

const SOURCE = 'line one *asterisk test*\nline two';
// Rendered (JanitorAI): 'line one asterisk test\nline two'

let passed = 0;
let failed = 0;

const assert = (name, cond, detail) => {
  if (cond) {
    passed++;
    console.log('  PASS  ' + name);
  } else {
    failed++;
    console.log('  FAIL  ' + name + (detail ? ' — ' + detail : ''));
  }
};

console.log('\n1. Exact match — selection entirely inside emphasis (v0.5.0 live case)');
{
  const r = spliceIntoSource(SOURCE, 'asterisk test', 'SMOKE-SPLICE-OK');
  assert('ok', r.ok, JSON.stringify(r));
  assert('mode=exact', r.mode === 'exact', r.mode);
  assert('value', r.value === 'line one *SMOKE-SPLICE-OK*\nline two', r.value);
  // Asterisks preserved in before/after — same as live smoke.
  assert('keeps surrounding markers', r.value.includes('*SMOKE-SPLICE-OK*'), r.value);
}

console.log('\n2. Boundary — selection crosses INTO emphasis');
{
  // Rendered selection "one asterisk" is not a contiguous raw substring
  // (raw has "one *asterisk"). Must use rendered-map path.
  const r = spliceIntoSource(SOURCE, 'one asterisk', 'FOO');
  assert('ok', r.ok, JSON.stringify(r));
  assert('mode=rendered', r.mode === 'rendered', r.mode);
  assert('contains FOO', r.value.includes('FOO'), r.value);
  // Orphan expansion absorbs opener+closer around the whole *asterisk test*
  // span so we don't leave " test*" behind.
  assert('absorbs full emphasis span', r.value === 'line FOO\nline two', r.value);
}

console.log('\n3. Boundary — selection crosses OUT of emphasis');
{
  const r = spliceIntoSource(SOURCE, 'asterisk test\nline', 'BAR');
  assert('ok', r.ok, JSON.stringify(r));
  assert('mode=rendered', r.mode === 'rendered', r.mode);
  assert('contains BAR', r.value.includes('BAR'), r.value);
  assert('no orphan opener before BAR', !/\*BAR/.test(r.value), r.value);
  // After expansion, opener before "asterisk" and closer after "test" should
  // be consumed when the selection started inside the span.
  assert('clean result shape', r.value === 'line one BAR two', r.value);
}

console.log('\n4. Boundary — selection spans whole emphasis plus neighbors');
{
  const r = spliceIntoSource(SOURCE, 'one asterisk test\nline', 'WHOLE');
  assert('ok', r.ok, JSON.stringify(r));
  assert('mode=rendered', r.mode === 'rendered', r.mode);
  assert('contains WHOLE', r.value.includes('WHOLE'), r.value);
  assert('no leftover asterisks from that span', (r.value.match(/\*/g) || []).length === 0, r.value);
}

console.log('\n5. Exact match still preferred when both would work');
{
  // "line one " has no markers — exact hit.
  const r = spliceIntoSource(SOURCE, 'line one ', 'X ');
  assert('ok', r.ok, JSON.stringify(r));
  assert('mode=exact', r.mode === 'exact', r.mode);
  assert('value', r.value === 'X *asterisk test*\nline two', r.value);
}

console.log('\n6. Ambiguous rendered match');
{
  const src = 'say *hi* then say *hi* again';
  const r = spliceIntoSource(src, 'hi', 'hey');
  // Exact match also ambiguous (two "hi" inside markers... wait, exact
  // "hi" appears twice in raw as well).
  assert('ambiguous', !r.ok && r.err === 'ambiguous', JSON.stringify(r));
}

console.log('\n6b. Ambiguous via rendered-map ONLY (plan_5 closing gate)');
{
  // Two near-identical emphasis spans. Search crosses INTO a marker so it
  // is NOT a contiguous raw substring (exact → not_found), but appears
  // twice once markers are stripped (rendered → ambiguous). Must refuse
  // rather than silently picking the first hit — critical once autoApply
  // is a Settings checkbox.
  const src = 'before *dup text* mid *dup text* after';
  const search = ' dup text'; // raw has " *dup text*" — space then *, not " d"
  const exactProbe = (() => {
    const matches = [];
    let i = 0;
    while (i <= src.length - search.length) {
      const j = src.indexOf(search, i);
      if (j === -1) break;
      matches.push(j);
      i = j + search.length;
    }
    return matches.length;
  })();
  assert('exact would miss (not contiguous in raw)', exactProbe === 0, String(exactProbe));

  const r = spliceIntoSource(src, search, 'SAFE');
  assert('refuses as ambiguous', !r.ok && r.err === 'ambiguous', JSON.stringify(r));
  assert('does not silently rewrite', r.value === undefined, JSON.stringify(r));
}

console.log('\n7. Double-newline normalization (rendered <p> join vs source \\n)');
{
  const src = 'para one\npara two *emph* here';
  const search = 'para one\n\npara two emph'; // what innerText sometimes yields
  const r = spliceIntoSource(src, search, 'JOINED');
  assert('ok via collapsed newlines', r.ok, JSON.stringify(r));
  assert('mode=rendered', r.mode === 'rendered', r.mode);
  assert('contains JOINED', r.value.includes('JOINED'), r.value);
}

console.log('\n8. Bold ** markers');
{
  const src = 'before **bold text** after';
  const r = spliceIntoSource(src, 'ore bold te', 'XX'); // crosses into/out of bold
  assert('ok', r.ok, JSON.stringify(r));
  assert('mode=rendered', r.mode === 'rendered', r.mode);
  assert('contains XX', r.value.includes('XX'), r.value);
}

console.log('\n9. Empty / not_found');
{
  assert('empty search', spliceIntoSource(SOURCE, '', 'x').err === 'empty');
  assert('missing', spliceIntoSource(SOURCE, 'zzzz-not-present', 'x').err === 'not_found');
}

console.log('\n10. buildRenderedMap sanity');
{
  const { rendered } = buildRenderedMap(SOURCE);
  assert('strips single asterisks', rendered === 'line one asterisk test\nline two', JSON.stringify(rendered));
  const bold = buildRenderedMap('a **b** c');
  assert('strips bold', bold.rendered === 'a b c', JSON.stringify(bold.rendered));
}

console.log('\n11. Userscript embeds splice helpers (single-file install)');
{
  const userSrc = fs.readFileSync(
    path.join(__dirname, '../src/janitorai-rewrite-assistant.user.js'),
    'utf8'
  );
  assert(
    'no @require splice.js',
    !/@require\s+\S*splice\.js/.test(userSrc),
    'still has @require for splice.js'
  );
  assert(
    'embeds createSpliceApi',
    userSrc.includes('function createSpliceApi'),
    'missing createSpliceApi'
  );
  assert(
    'has splice-helpers markers',
    userSrc.includes('// --- splice-helpers:start ---') &&
      userSrc.includes('// --- splice-helpers:end ---'),
    'missing markers'
  );
}

console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
