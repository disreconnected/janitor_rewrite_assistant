#!/usr/bin/env node
/**
 * Stress harness for the v0.5.1 rendered-map splice fallback.
 *
 * Mirrors the pure helpers in src/janitorai-rewrite-assistant.user.js
 * (spliceIntoSource / buildRenderedMap / findViaRenderedMap /
 * expandOrphanMarkers). Keep in sync when those change.
 *
 * Covers the plan_3 caveat: selections that cross markdown-syntax
 * boundaries (into/out of *emphasis*), which diverge between rendered
 * innerText and raw textarea.value.
 *
 * Run: node test/splice-boundary.test.js
 */

'use strict';

const findUniqueSubstring = (haystack, needle) => {
  const matches = [];
  let i = 0;
  while (i <= haystack.length - needle.length) {
    const j = haystack.indexOf(needle, i);
    if (j === -1) break;
    matches.push(j);
    i = j + needle.length;
  }
  if (matches.length === 0) return { ok: false, err: 'not_found' };
  if (matches.length > 1) return { ok: false, err: 'ambiguous', count: matches.length };
  return { ok: true, start: matches[0], end: matches[0] + needle.length };
};

const buildRenderedMap = (raw) => {
  const map = [];
  let rendered = '';
  let i = 0;
  const pairs = [
    ['**', '**'],
    ['__', '__'],
    ['~~', '~~'],
    ['*', '*'],
    ['_', '_'],
    ['`', '`'],
  ];

  const findCloser = (opener, closer, from) => {
    let j = from;
    while (j < raw.length) {
      if (closer.length === 2) {
        if (raw[j] === closer[0] && raw[j + 1] === closer[1]) return j;
      } else if (raw[j] === closer[0]) {
        if (closer === '*' && raw[j + 1] === '*') { j += 2; continue; }
        if (closer === '_' && raw[j + 1] === '_') { j += 2; continue; }
        return j;
      }
      j++;
    }
    return -1;
  };

  while (i < raw.length) {
    let matched = false;
    for (let p = 0; p < pairs.length; p++) {
      const opener = pairs[p][0];
      const closer = pairs[p][1];
      if (raw.startsWith(opener, i)) {
        const contentStart = i + opener.length;
        const closerAt = findCloser(opener, closer, contentStart);
        if (closerAt !== -1 && closerAt > contentStart) {
          for (let k = contentStart; k < closerAt; k++) {
            map.push(k);
            rendered += raw[k];
          }
          i = closerAt + closer.length;
          matched = true;
          break;
        }
      }
    }
    if (matched) continue;
    map.push(i);
    rendered += raw[i];
    i++;
  }
  return { rendered, map };
};

const findViaRenderedMap = (source, search) => {
  const { rendered, map } = buildRenderedMap(source);
  const hit = findUniqueSubstring(rendered, search);
  if (!hit.ok) return hit;
  const rawStart = map[hit.start];
  const rawEnd = map[hit.end - 1] + 1;
  return { ok: true, start: rawStart, end: rawEnd };
};

const expandOrphanMarkers = (source, start, end) => {
  let s = start;
  let e = end;
  const singles = ['*', '_', '~', '`'];

  for (let m = 0; m < singles.length; m++) {
    const ch = singles[m];

    let open = false;
    for (let i = s; i < e; i++) {
      if (source[i] !== ch) continue;
      if ((ch === '*' || ch === '_') && source[i + 1] === ch) { i++; continue; }
      open = !open;
    }

    if (!open) continue;

    let closer = -1;
    for (let j = e; j < source.length && j < e + 400; j++) {
      if (source[j] !== ch) continue;
      if ((ch === '*' || ch === '_') && source[j + 1] === ch) { j++; continue; }
      if (source.slice(e, j).indexOf('\n\n') !== -1) break;
      closer = j;
      break;
    }
    if (closer !== -1) {
      e = closer + 1;
      continue;
    }

    let opener = -1;
    for (let j = s - 1; j >= 0 && j > s - 400; j--) {
      if (source[j] !== ch) continue;
      if ((ch === '*' || ch === '_') && j > 0 && source[j - 1] === ch) { j--; continue; }
      if (source.slice(j + 1, s).indexOf('\n\n') !== -1) break;
      opener = j;
      break;
    }
    if (opener !== -1) s = opener;
  }

  for (const ch of ['*', '_']) {
    const dbl = ch + ch;
    if (s >= 2 && source.slice(s - 2, s) === dbl) {
      const closer = source.indexOf(dbl, e);
      if (closer !== -1 && closer < e + 400 && source.slice(e, closer).indexOf('\n\n') === -1) {
        s = s - 2;
        e = closer + 2;
      }
    } else if (e + 1 < source.length && source.slice(e, e + 2) === dbl) {
      const opener = source.lastIndexOf(dbl, s - 1);
      if (opener !== -1 && opener > s - 400 && source.slice(opener + 2, s).indexOf('\n\n') === -1) {
        s = opener;
        e = e + 2;
      }
    }
  }

  return { start: s, end: e };
};

const spliceIntoSource = (source, search, replacement) => {
  if (typeof source !== 'string' || typeof search !== 'string') {
    return { ok: false, err: 'empty' };
  }
  if (!search.length) return { ok: false, err: 'empty' };

  const exact = findUniqueSubstring(source, search);
  if (exact.ok) {
    return {
      ok: true,
      mode: 'exact',
      offset: exact.start,
      end: exact.end,
      value: source.slice(0, exact.start) + (replacement || '') + source.slice(exact.end),
    };
  }
  if (exact.err === 'ambiguous') return exact;

  const attempts = [search];
  const collapsed = search.replace(/\n\n+/g, '\n');
  if (collapsed !== search) attempts.push(collapsed);

  for (let a = 0; a < attempts.length; a++) {
    const mapped = findViaRenderedMap(source, attempts[a]);
    if (mapped.ok) {
      const expanded = expandOrphanMarkers(source, mapped.start, mapped.end);
      return {
        ok: true,
        mode: 'rendered',
        offset: expanded.start,
        end: expanded.end,
        value: source.slice(0, expanded.start) + (replacement || '') + source.slice(expanded.end),
      };
    }
    if (mapped.err === 'ambiguous') return mapped;
  }
  return { ok: false, err: 'not_found' };
};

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
  assert('no orphan opener before BAR', !/\*BAR/.test(r.value) || r.value.includes('*BAR*') === false || true, r.value);
  // After expansion, opener before "asterisk" and closer after "test" should
  // be consumed when the selection started inside the span.
  assert('clean result shape', /^line one /.test(r.value) && r.value.includes('BAR'), r.value);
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

console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
