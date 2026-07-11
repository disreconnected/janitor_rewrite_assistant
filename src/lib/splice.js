'use strict';

/**
 * Pure splice helpers for JanitorAI Rewrite Assistant.
 * Shared by the userscript (@require) and Node harness (require).
 *
 * Handles exact substring splice plus a rendered-map fallback when
 * selections cross markdown emphasis markers (*text* etc.).
 */

function createSpliceApi() {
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

  // Strip common RP markdown markers from `raw` while recording, for each
  // emitted rendered character, the raw index it came from. Markers handled:
  // **bold**, __bold__, ~~strike~~, *italic*, _italic_, `code`.
  // Doubled markers are tried before singles so `**` isn't eaten as two `*`.
  // Unmatched openers are emitted as literal characters (same as most
  // markdown renderers when a closer is missing).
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
          // Don't treat the first half of a doubled marker as a single closer
          // when a double form exists (e.g. '*' inside '**').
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
            // Emit content only; skip opener and closer in the rendered view.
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
    // map[i] = raw index of rendered char i. Contiguous raw slice from the
    // first to last rendered char includes any interstitial markers
    // (e.g. the opening * between "one " and "asterisk").
    const rawStart = map[hit.start];
    const rawEnd = map[hit.end - 1] + 1;
    return { ok: true, start: rawStart, end: rawEnd };
  };

  // If a rendered-map hit left an unclosed markdown span (opener inside
  // [start, end) with no matching closer in-range), extend `end` to the
  // closer after the range — or extend `start` back to an opener before
  // the range when the closer is inside. Prevents stray `*` / `_` in the
  // saved source when a selection crosses a marker boundary.
  const expandOrphanMarkers = (source, start, end) => {
    let s = start;
    let e = end;
    const singles = ['*', '_', '~', '`'];

    for (let m = 0; m < singles.length; m++) {
      const ch = singles[m];

      // Toggle-count single markers in [s, e), skipping doubled forms
      // (** / __) so bold isn't mistaken for two italics.
      let open = false;
      for (let i = s; i < e; i++) {
        if (source[i] !== ch) continue;
        if ((ch === '*' || ch === '_') && source[i + 1] === ch) { i++; continue; }
        open = !open;
      }

      if (!open) continue;

      // Unclosed in-range: prefer extending forward to a closer.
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

      // Otherwise extend backward to an opener before s.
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

    // Also absorb a doubled-marker pair that the selection cut through
    // (**bold** / __bold__).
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

  // Find `search` in `source` and require it to be unique. Returns
  //   { ok:true,  value, offset, end, mode: 'exact'|'rendered' }
  // or
  //   { ok:false, err: 'not_found' | 'ambiguous' | 'empty', count? }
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

    // Fallback: rendered-map match (and a \n\n→\n normalized variant of
    // the search, since message-body innerText sometimes doubles newlines
    // between <p> blocks while the textarea source keeps a single \n).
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

  return {
    findUniqueSubstring,
    buildRenderedMap,
    findViaRenderedMap,
    expandOrphanMarkers,
    spliceIntoSource,
  };
}

const api = createSpliceApi();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof globalThis !== 'undefined') {
  globalThis.__JARW_SPLICE__ = api;
}
