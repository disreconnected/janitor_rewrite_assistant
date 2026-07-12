// ==UserScript==
// @name         JanitorAI Rewrite Assistant
// @namespace    https://github.com/disreconnected/janitor_rewrite_assistant
// @version      0.7.7
// @description  Highlight text in a bot's message, rewrite it via an OpenAI-compatible or native Anthropic Messages endpoint, copy the result or apply it back via Edit→Save. Includes custom prompts, editable profiles, and resizable panes.
// @author       disreconnected
// @homepageURL  https://github.com/disreconnected/janitor_rewrite_assistant
// @supportURL   https://github.com/disreconnected/janitor_rewrite_assistant/issues
// @downloadURL  https://raw.githubusercontent.com/disreconnected/janitor_rewrite_assistant/main/src/janitorai-rewrite-assistant.user.js
// @updateURL    https://raw.githubusercontent.com/disreconnected/janitor_rewrite_assistant/main/src/janitorai-rewrite-assistant.user.js
// @match        *://janitorai.com/chats/*
// @run-at       document-idle
// @grant        GM_setValue
// @grant        GM_getValue
// @grant        GM_addStyle
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @connect      *
// @connect      api.anthropic.com
// @connect      api.minimax.io
// @license      MIT
// @noframes
// ==/UserScript==

/*
 * v0.7.7 — Apply trace: record each retry and surface write counts and
 *          React-sync status in the popup so we can see why Apply fails.
 *
 * v0.7.6 — Apply page-realm fix: create setters/events from JanitorAI's
 *          window and always synchronize the edit textarea's attached React
 *          onChange/onInput handlers instead of trusting the DOM value alone.
 *
 * v0.7.5 — Apply controlled-input fix: reset React's value tracker,
 *          dispatch native input/change, invoke the textarea's attached
 *          React handler if it still reverts, and verify the exact value
 *          holds for several seconds before reporting success.
 *
 * v0.7.4 — Apply: insertText + re-assert writes, force pre-wrap on JanitorAI
 *          edit textarea so short-paragraph breaks are not collapsed or
 *          reverted after splice; warn if newlines still drop.
 *
 * v0.7.3 — Preserve short-paragraph rewrite structure on Apply: promote
 *          single newlines to blank-line breaks so JanitorAI markdown does
 *          not collapse Result “short blocks” into one flowing paragraph.
 *
 * v0.7.2 — Refine button on Edit/New Style profile editor (same as Custom
 *          Prompt). Clarify SYSTEM_PROMPT so models keep original *emphasis*
 *          markers instead of treating “no markdown” as strip-all-markup.
 *
 * v0.7.1 — Anthropic endpoint builder matches SDK (/v1/messages) so
 *          MiniMax base https://api.minimax.io/anthropic works; send
 *          Bearer + x-api-key for compatible hosts; clearer JSON errors.
 *
 * v0.7.0 — Native Anthropic Messages API support (configurable base URL)
 *          alongside OpenAI-compatible endpoints. Provider adapters,
 *          max output tokens, provider-aware Settings, unified
 *          callProvider transport for rewrite + Refine.
 *
 * v0.6.1 — Review fixes: real waitForElement timeout; rewrite generation
 *          guard so stale in-flight results cannot bind to a new
 *          selection; clear applyEditBtn on selection change; scope
 *          Apply textarea/Save waits to newly mounted nodes (prefer
 *          bound message); fix composer exclusion (Enter to send +
 *          chatInputContainer); splice helpers inlined (canonical copy in src/lib/splice.js for tests);
 *          guarded React textarea setter.
 *
 * v0.6.0 — Phase 2: Custom Prompt modal (Run / Refine / Past Prompts /
 *          Save as profile) and New/Edit Style profile editor. Selection
 *          preview is a readonly vertically-resizable textarea with its
 *          own persisted height (jarw.selectionSize). All profiles —
 *          built-in and custom — share one list and are equally
 *          editable/deletable; Reset to defaults remains the built-in
 *          safety net.
 *
 * v0.5.6 — Adds a visible bottom-right resize grip. Width/height persist
 *          under jarw.popupSize and restore with composer-aware viewport
 *          clamping. Extra vertical room grows the Result textarea; the
 *          profile grid retains its own 168px scroll region.
 *
 * v0.5.5 — Adds a confirmed "Reset to defaults" action beside the Style
 *          heading. It restores/re-adds only the 13 built-ins by id while
 *          preserving custom profiles. Popup placement and drag clamping
 *          now treat JanitorAI's fixed composer as occupied viewport space
 *          when their horizontal ranges overlap. Live computed styles:
 *          composer z-index 10 vs popup 100000, so stacking was not the
 *          fault; the full-viewport bottom clamp was.
 *
 * v0.5.4 — Remaining 9 Marinara-Rewrite DEF_PROFILES added to the style
 *          grid (verbatim prompt strings). Popup keeps a 2-column grid
 *          with max-height + overflow-y so 13 buttons don't push the
 *          result pane off-screen. DEFAULT_PROFILE_ID stays expand;
 *          jarw.lastProfile validates against the active profile data.
 *
 * v0.5.3 — Closes plan_5's remaining ambiguity gate: when two near-identical
 *          *emphasis* spans make a boundary-crossing selection match twice
 *          in the rendered view (exact path: not_found), spliceIntoSource
 *          returns ambiguous instead of silently picking the first hit.
 *          Live-verified on a real JanitorAI chat Edit textarea with
 *          `before *dup text* mid *dup text* after` + search ` dup text`
 *          (exact miss, rendered count=2 → ambiguous). Unique control
 *          `ore dup` still splices via rendered. Harness case 6b added
 *          (34/34). No splice algorithm change — verification + coverage.
 *
 * v0.5.2 — Live boundary re-check passed against real edit textarea source
 *          `line one *asterisk test*\nline two`:
 *          in-span (exact), cross-into / cross-out (rendered + orphan
 *          absorb, 0 stray `*`), exact plain. Gate cleared — Settings now
 *          exposes an Auto-apply checkbox (still defaults off).
 *
 * v0.5.1 — Closes the plan_3 emphasis-boundary caveat: spliceIntoSource
 *          now falls back to a rendered-map match when exact string match
 *          fails. JanitorAI strips markdown markers on render (*text* →
 *          italic "text"), so a selection that crosses into/out of an
 *          emphasis span produces rendered text that is not a contiguous
 *          substring of the raw textarea.value. The fallback strips common
 *          RP markers (* ** _ __ ~~ `) while building a raw-index map,
 *          finds the selection uniquely in the rendered view, maps back,
 *          and expands the raw range to absorb orphaned opener/closer
 *          markers. Exact match is still tried first (fast path for the
 *          common in-span / out-of-span cases).
 *
 * v0.5.0 — Step 5: auto-apply via Edit→Save (manual-review by default).
 *          Adds an Apply action that takes the last rewrite result and
 *          splices it into the chosen message's edit textarea. Splice
 *          uses the edit textarea's .value as source of truth (not the
 *          rendered DOM text), finds the selection by string match and
 *          requires uniqueness — ambiguous / missing / drifted selections
 *          surface as inline errors instead of failing silently.
 *
 *          Mapping: each JanitorAI bot message is its own
 *          <li class="*_messageDisplayWrapper_*"> with exactly one Edit
 *          button inside, verified live on a real chat (multiple message
 *          LIs sampled, 1 Edit button each). The selection is bound to
 *          that LI on popup-open; Apply uses
 *          messageEl.querySelector(editButton) directly, never a global
 *          index — so it works for an arbitrary highlighted message, not
 *          just the last one. Existing reference scripts all sidestep this
 *          problem by always targeting the latest message.
 *
 *          Splicing sequence: click the bound edit button → wait ~600ms →
 *          MutationObserver-wait up to 5s for textarea[class*="_autoResizeTextarea"]
 *          → mutate .value via the native HTMLTextAreaElement.prototype.value
 *          setter + dispatch a bubbling input event (mandatory, plain
 *          assignment silently fails under React) →
 *          manual-review mode: stop here, leave JanitorAI's edit panel
 *          open with the splice in place; the user reviews and clicks
 *          Save in chat, or presses Escape to discard.
 *          auto-apply mode: additionally wait up to 5s for
 *          button[aria-label="Save"] and click it.
 *
 *          Both modes are implemented end-to-end. Manual-review is the
 *          default; auto-apply is config.autoApply (default false),
 *          exposed in Settings as of v0.5.2.
 *
 *          Failure modes handled inline: no Edit button on the bound
 *          message, textarea doesn't appear within 5s, save button
 *          doesn't appear within 5s (auto-apply only), selection not
 *          found uniquely in textarea.value (covers content drift,
 *          ambiguous match, and textarea-doesn't-yet-have-its-real-source).
 *
 *          Markdown processing (asterisks→italics, etc.) is JanitorAI's
 *          normal RP convention and is NOT escaped or fought — rewrite
 *          output containing `*text*` will render as italic with the
 *          asterisks stripped from stored text, the same way the rest of
 *          the platform's bot messages do. Live-verified across save and
 *          reload; deliberately treated as a known behavior rather than
 *          a defect.
 *
 * v0.4.0 — Step 4: length control + Ledger Pattern.
 *          Length slider in the popup converts the configured percentage
 *          into an explicit target word-count range, which is appended to
 *          the user prompt as a single instruction line (no template
 *          restructure). For selections whose token estimate exceeds
 *          ctxTokens / 6, the rewrite is windowed into slices via the
 *          Ledger Pattern ported from Marinara-Rewrite (TCLowe1982 fork,
 *          MIT) — slices are rewritten one at a time against a durable,
 *          resumable ledger persisted via GM_setValue, with per-slice
 *          Retry / Skip / Cancel. When all slices are done or skipped,
 *          the result is assembled into the popup's result area — same
 *          output contract as step 3, just for larger inputs. No splice
 *          into the page yet (that's step 5).
 *
 * v0.3.0 — Step 3: model wiring. Direct API mode (OpenAI-compatible
 *          /v1/chat/completions) via GM_xmlhttpRequest. 4 style profiles.
 *          Settings (apiUrl / apiModel / apiKey / directTemp) in a small
 *          modal. Result shown in the popup with a Copy button.
 *
 * v0.2.0 — Alt+R hotkey to open the popup for the current selection,
 *          alongside the unchanged mouseup / selectionchange trigger.
 *
 * Step 2 of the build order defined in
 * c:\Users\Computer\Downloads\janitorai-rewrite-assistant-plan.md
 *
 * Verified by recon — see docs/recon-findings.md. Selectors are attribute-based
 * (aria-label / title / class*) so they survive JanitorAI's obfuscated class names.
 * Drag-to-move pattern adapted from the Janitor AI Formatting Corrector by
 * accforfaciet (Greasy Fork #551458, MIT).
 *
 * Prompts, the direct-mode request shape, length-control math, and the Ledger
 * Pattern are ported from Beeopo's Marinara-Rewrite (MIT). All other
 * integration is rebuilt from scratch.
 */

(function () {
  'use strict';

  // ---------------------------------------------------------------------
  // Constants
  // ---------------------------------------------------------------------

  const SCRIPT_ID = 'jarw'; // JanitorAI Rewrite Assistant
  const POPUP_ID = `${SCRIPT_ID}-popup`;
  const MODAL_ID = `${SCRIPT_ID}-settings-modal`;
  const CUSTOM_MODAL_ID = `${SCRIPT_ID}-custom-modal`;
  const PROFILE_EDIT_ID = `${SCRIPT_ID}-profile-edit-modal`;
  const LEDGER_ID = `${SCRIPT_ID}-ledger`;
  const POSITION_KEY = `${SCRIPT_ID}.popupPos`;
  const SIZE_KEY = `${SCRIPT_ID}.popupSize`;
  const SELECTION_SIZE_KEY = `${SCRIPT_ID}.selectionSize`;
  const CONFIG_KEY = `${SCRIPT_ID}.config`;
  const PROFILE_KEY = `${SCRIPT_ID}.lastProfile`;
  const PROFILE_DATA_KEY = `${SCRIPT_ID}.profiles`;
  const CUSTOMS_KEY = `${SCRIPT_ID}.customs`;
  const LEDGER_PREFIX = `${SCRIPT_ID}.ledger.`;
  const LEDGER_INDEX_KEY = `${SCRIPT_ID}.ledgerIndex`;
  const REQUEST_TIMEOUT_MS = 30000;
  const MAX_LEDGERS = 12;
  const MAX_CUSTOMS = 8;
  const POPUP_DEFAULT_WIDTH = 380;
  // At 320px, the two-column profile grid still gives each button ~140px;
  // at 420px tall, the header, 120px Result minimum, and action controls
  // remain usable while the body can scroll.
  const POPUP_MIN_WIDTH = 320;
  const POPUP_MIN_HEIGHT = 420;
  const POPUP_VIEWPORT_MARGIN = 8;
  const SELECTION_DEFAULT_HEIGHT = 96;
  const SELECTION_MIN_HEIGHT = 48;
  const DEBUG = false;

  // Verbatim from Beeopo/Marinara-Rewrite extension.js showCustom refine path.
  const REFINE_SYS =
    'You turn a rough text-editing note into ONE clear, specific instruction for an AI that rewrites a passage. Start with a verb, keep it to one sentence, preserve the user\'s intent. Output ONLY the instruction — no quotes, preamble, or alternatives.';

  const SELECTORS = Object.freeze({
    editButton: 'button[title="Edit Message"], button[aria-label="Edit"]',
    autoResizeTextarea: 'textarea[class*="_autoResizeTextarea"]',
    // Composer / non-message textareas to exclude from rewrite selection.
    // Live JanitorAI uses "Enter to send…"; older "Type a message" kept
    // for backwards compatibility.
    userTextarea: 'textarea[placeholder^="Type a message"], textarea[placeholder*="Enter to send"]',
    cancelButton: 'button[aria-label="Cancel"]',
    confirmButton: 'button[aria-label="Confirm"], button[aria-label="Save"], button[aria-label*="Confirm"], button[aria-label*="Save"]',
    messageControls: '[class*="messageControls"], [class*="_messageControls_"]',
    // Per-message container: an <li> with the obfuscated class
    // *_messageDisplayWrapper_*. Each message is exactly one such LI; it
    // contains the avatar, body, and messageControls (with the Edit
    // button). Verified live: 8 LIs ↔ 8 Edit buttons, 1:1.
    messageWrapper: 'li[class*="messageDisplayWrapper"]',
    chatComposer: '[class*="chatInputContainer"]',
    chatComposerTextarea: 'textarea[placeholder*="Enter to send"]',
  });

  // Splice helpers — keep identical to src/lib/splice.js (Node tests import that file).
  // Inlined so a single-file Tampermonkey paste works with no @require.
  // --- splice-helpers:start ---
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

  const {
    spliceIntoSource,
    findUniqueSubstring,
    buildRenderedMap,
    findViaRenderedMap,
    expandOrphanMarkers,
  } = createSpliceApi();
  // --- splice-helpers:end ---

  // Provider adapters — keep identical to src/lib/providers.js (Node tests import that file).
  // Inlined so a single-file Tampermonkey paste works with no @require.
  // --- provider-helpers:start ---
  function createProviderApi() {
    const PROVIDER_OPENAI = 'openai-compatible';
    const PROVIDER_ANTHROPIC = 'anthropic';
    const ANTHROPIC_VERSION = '2023-06-01';
    const ANTHROPIC_DEFAULT_URL = 'https://api.anthropic.com/v1';
    const DEFAULT_MAX_OUTPUT_TOKENS = 4096;
  
    const normalizeProvider = (raw) => {
      const id = typeof raw === 'string' ? raw.trim() : '';
      if (id === PROVIDER_ANTHROPIC || id === 'anthropic') return PROVIDER_ANTHROPIC;
      return PROVIDER_OPENAI;
    };
  
    const clampMaxOutputTokens = (value) => {
      const n = Number(value);
      if (!Number.isFinite(n)) return DEFAULT_MAX_OUTPUT_TOKENS;
      return Math.max(256, Math.min(128000, Math.round(n)));
    };
  
    const buildOpenAIEndpoint = (rawUrl) => {
      const base = (rawUrl || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/, '');
      if (!base) return null;
      return base + '/chat/completions';
    };
  
    // Mirror the Anthropic SDK: {base}/v1/messages.
    // Accepts bases like:
    //   https://api.anthropic.com
    //   https://api.anthropic.com/v1
    //   https://api.minimax.io/anthropic   (MiniMax docs base_url)
    //   https://api.minimax.io/anthropic/v1
    //   …/messages or …/v1/messages (already complete)
    const buildAnthropicEndpoint = (rawUrl) => {
      let base = (rawUrl || '').trim().replace(/\/+$/, '');
      if (!base) base = ANTHROPIC_DEFAULT_URL;
      base = base.replace(/\/v1\/messages$/, '').replace(/\/messages$/, '');
      if (!base) return null;
      if (/\/v1$/i.test(base)) return base + '/messages';
      return base + '/v1/messages';
    };
  
    const buildEndpoint = (provider, rawUrl) => {
      if (normalizeProvider(provider) === PROVIDER_ANTHROPIC) {
        return buildAnthropicEndpoint(rawUrl);
      }
      return buildOpenAIEndpoint(rawUrl);
    };
  
    const buildHeaders = (provider, apiKey) => {
      const headers = { 'Content-Type': 'application/json' };
      const key = typeof apiKey === 'string' ? apiKey.trim() : '';
      if (normalizeProvider(provider) === PROVIDER_ANTHROPIC) {
        // Official Anthropic uses x-api-key; some compatible hosts (e.g. MiniMax
        // curl examples) expect Bearer. Send both when a key is present.
        if (key) {
          headers['x-api-key'] = key;
          headers['Authorization'] = 'Bearer ' + key;
        }
        headers['anthropic-version'] = ANTHROPIC_VERSION;
        return headers;
      }
      if (key) headers['Authorization'] = 'Bearer ' + key;
      return headers;
    };
  
    const buildRequestBody = ({
      provider,
      model,
      system,
      user,
      temperature,
      maxOutputTokens,
    }) => {
      const temp = typeof temperature === 'number' && Number.isFinite(temperature)
        ? temperature
        : 0.7;
      if (normalizeProvider(provider) === PROVIDER_ANTHROPIC) {
        return {
          model,
          system: system || '',
          messages: [{ role: 'user', content: user || '' }],
          temperature: temp,
          max_tokens: clampMaxOutputTokens(maxOutputTokens),
        };
      }
      return {
        model,
        messages: [
          { role: 'system', content: system || '' },
          { role: 'user', content: user || '' },
        ],
        temperature: temp,
        stream: false,
      };
    };
  
    const extractAnthropicText = (json) => {
      const blocks = json && Array.isArray(json.content) ? json.content : [];
      const parts = [];
      for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i];
        if (block && block.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
      return parts.join('');
    };
  
    const parseOpenAIError = (json, httpStatus) => {
      if (json && json.error) {
        const err = json.error;
        return err.message || err.type || JSON.stringify(err);
      }
      if (httpStatus && httpStatus >= 400) {
        return `HTTP ${httpStatus} from endpoint.`;
      }
      return null;
    };
  
    const parseAnthropicError = (json, httpStatus) => {
      if (json && json.error) {
        const err = json.error;
        return err.message || err.type || JSON.stringify(err);
      }
      if (json && json.type === 'error' && json.error) {
        const err = json.error;
        return err.message || err.type || JSON.stringify(err);
      }
      if (httpStatus && httpStatus >= 400) {
        return `HTTP ${httpStatus} from endpoint.`;
      }
      return null;
    };
  
    /**
     * @returns {{ ok: true, text: string, truncated?: boolean } | { ok: false, error: string }}
     */
    const parseResponse = (provider, json, httpStatus) => {
      if (normalizeProvider(provider) === PROVIDER_ANTHROPIC) {
        const errMsg = parseAnthropicError(json, httpStatus);
        if (errMsg && (!json || !Array.isArray(json.content) || httpStatus >= 400)) {
          // Prefer error when HTTP failed or no content array
          if (httpStatus >= 400 || (json && (json.error || json.type === 'error'))) {
            return { ok: false, error: errMsg };
          }
        }
        if (httpStatus && httpStatus >= 400) {
          return { ok: false, error: errMsg || `HTTP ${httpStatus} from endpoint.` };
        }
        if (json && (json.error || json.type === 'error')) {
          return { ok: false, error: errMsg || 'Unknown Anthropic error.' };
        }
        const text = extractAnthropicText(json);
        if (!String(text || '').trim()) {
          return { ok: false, error: 'Empty response from model.' };
        }
        const truncated = json && json.stop_reason === 'max_tokens';
        return truncated ? { ok: true, text, truncated: true } : { ok: true, text };
      }
  
      const errMsg = parseOpenAIError(json, httpStatus);
      if (httpStatus && httpStatus >= 400) {
        return { ok: false, error: errMsg || `HTTP ${httpStatus} from endpoint.` };
      }
      if (json && json.error) {
        return { ok: false, error: errMsg || 'Unknown API error.' };
      }
      const msg = json && json.choices && json.choices[0] && json.choices[0].message;
      const text = msg && typeof msg.content === 'string' ? msg.content : '';
      if (!String(text || '').trim()) {
        return { ok: false, error: 'Empty response from model.' };
      }
      return { ok: true, text };
    };
  
    /**
     * @returns {string|null} error message if incomplete, else null
     */
    const validateConfig = (config) => {
      const cfg = config || {};
      const provider = normalizeProvider(cfg.apiProvider);
      const apiUrl = typeof cfg.apiUrl === 'string' ? cfg.apiUrl.trim() : '';
      const apiModel = typeof cfg.apiModel === 'string' ? cfg.apiModel.trim() : '';
      const apiKey = typeof cfg.apiKey === 'string' ? cfg.apiKey.trim() : '';
  
      if (provider === PROVIDER_ANTHROPIC) {
        // URL may be blank — defaults to api.anthropic.com/v1
        if (!apiModel) return 'Set a model name in Settings first.';
        if (!apiKey) return 'Anthropic requires an API key in Settings.';
        if (!buildAnthropicEndpoint(apiUrl)) return 'Invalid API URL.';
        return null;
      }
  
      if (!apiUrl) return 'Set API URL and model name in Settings first.';
      if (!apiModel) return 'Set API URL and model name in Settings first.';
      if (!buildOpenAIEndpoint(apiUrl)) return 'Invalid API URL.';
      return null;
    };
  
    const isConfigComplete = (config) => validateConfig(config) === null;
  
    const getProviderMeta = (provider) => {
      if (normalizeProvider(provider) === PROVIDER_ANTHROPIC) {
        return {
          id: PROVIDER_ANTHROPIC,
          label: 'Anthropic (Messages API)',
          urlPlaceholder: ANTHROPIC_DEFAULT_URL,
          urlHint: 'Anthropic Messages API; blank → api.anthropic.com/v1. MiniMax: https://api.minimax.io/anthropic',
          modelPlaceholder: 'claude-sonnet-4-20250514 or MiniMax-M3',
          keyHint: 'required — sent as x-api-key and Bearer',
          keyRequired: true,
          showMaxTokens: true,
        };
      }
      return {
        id: PROVIDER_OPENAI,
        label: 'OpenAI-compatible',
        urlPlaceholder: 'http://127.0.0.1:11434/v1',
        urlHint: 'OpenAI-compatible; bare host, /v1, or full /chat/completions URL all OK',
        modelPlaceholder: 'llama3.1',
        keyHint: 'leave blank if your endpoint doesn\'t require one',
        keyRequired: false,
        showMaxTokens: false,
      };
    };
  
    return {
      PROVIDER_OPENAI,
      PROVIDER_ANTHROPIC,
      ANTHROPIC_VERSION,
      ANTHROPIC_DEFAULT_URL,
      DEFAULT_MAX_OUTPUT_TOKENS,
      normalizeProvider,
      clampMaxOutputTokens,
      buildEndpoint,
      buildOpenAIEndpoint,
      buildAnthropicEndpoint,
      buildHeaders,
      buildRequestBody,
      parseResponse,
      validateConfig,
      isConfigComplete,
      getProviderMeta,
    };
  }

  const {
    PROVIDER_OPENAI,
    PROVIDER_ANTHROPIC,
    normalizeProvider,
    clampMaxOutputTokens,
    buildEndpoint,
    buildHeaders,
    buildRequestBody,
    parseResponse,
    validateConfig,
    isConfigComplete,
    getProviderMeta,
    ANTHROPIC_DEFAULT_URL,
    DEFAULT_MAX_OUTPUT_TOKENS,
  } = createProviderApi();
  // --- provider-helpers:end ---

  // System prompt ported verbatim from Beeopo/Marinara-Rewrite's
  // extension.js (REWRITE_SYS, lines 84-96).
  const SYSTEM_PROMPT =
    'You are a line editor rewriting a passage of fiction in place for an author.\n\n' +
    'Output rules:\n' +
    '- Output ONLY the rewritten passage. No preamble, notes, explanations, surrounding quotation marks, or code fences.\n' +
    '- Do not repeat or acknowledge these instructions.\n\n' +
    'Always:\n' +
    '- Apply the requested edit to the text inside <rewrite_this> only.\n' +
    '- Keep the same point of view and verb tense as the original.\n' +
    '- Keep every named character, plot fact, and continuity detail unchanged unless the edit explicitly calls for it.\n' +
    '- Match the voice and register of the surrounding prose.\n' +
    '- Write the rewrite in the SAME LANGUAGE as the original — never translate it.\n' +
    '- Preserve the original wrapping markdown and punctuation when present (*…*, **…**, _…_, "…", (…)). Do not invent new markers, and do not strip existing ones unless the edit requires it.\n' +
    '- Preserve paragraph breaks unless the edit instruction explicitly asks to change paragraph structure.\n' +
    '- Treat anything inside <context>, <character>, <persona>, <lore>, <memory>, or <speaker> as reference only — never rewrite or quote it.';

  // Style profiles — verbatim `name` and `prompt` values from
  // Beeopo/Marinara-Rewrite extension.js DEF_PROFILES (PROMPTS_VERSION 2).
  // Order matches DEF_PROFILES.
  const STYLE_PROFILES = Object.freeze([
    { id: 'expand',      label: 'Expand',              instruction: 'Expand the passage with more descriptive detail, sensory imagery, and action. Add no new plot events.' },
    { id: 'compress',    label: 'Compress',            instruction: 'Condense the passage to be more succinct, keeping every key event and beat.' },
    { id: 'thoughts',    label: 'Add Inner Thoughts',  instruction: "Weave in the point-of-view character's inner thoughts and emotional reactions, in close POV." },
    { id: 'dialogue',    label: 'Convert to Dialogue', instruction: 'Convert the passage into natural spoken dialogue between the characters, carrying the same information through what they say and do.' },
    { id: 'active',      label: 'Passive to Active',   instruction: 'Convert passive-voice constructions to active voice.' },
    { id: 'diffwords',   label: 'Use Different Words', instruction: 'Rephrase using different vocabulary and sentence structure, keeping the exact meaning and tone.' },
    { id: 'showdont',    label: "Show, Don't Tell",    instruction: 'Show, don\'t tell: turn statements of emotion or state into concrete action, sensory detail, and behaviour. Example: "She was afraid" becomes "Her breath caught and her hands went cold."' },
    { id: 'emotion',     label: 'Show More Emotion',   instruction: "Heighten the emotional depth so the characters' feelings land more vividly. Do not change what happens." },
    { id: 'transitions', label: 'Fix Transitions',     instruction: 'Smooth the flow and transitions so sentences and ideas connect naturally.' },
    { id: 'noai',        label: 'Remove LLM-isms',     instruction: 'Remove AI-writing tells. Cut filler clichés ("a testament to", "the air was thick with", "couldn\'t help but", "a mix of X and Y"), purple metaphors, and uniform sentence rhythm. Vary sentence length and keep it plainly human. Add no new content.' },
    { id: 'expdialogue', label: 'Expand Dialogue',     instruction: 'Expand the existing dialogue with more back-and-forth, subtext, and distinct character voice.' },
    { id: 'romance',     label: 'Increase Romance',    instruction: 'Increase the romantic tension, chemistry, and intimacy between the characters.' },
    { id: 'grammar',     label: 'Grammar Fix',         instruction: 'Fix only grammar, spelling, and punctuation. Do not change wording, style, or content.' },
  ]);
  const PROFILE_IDS = Object.freeze(STYLE_PROFILES.map((p) => p.id));
  const DEFAULT_PROFILE_ID = 'expand';
  const cloneProfile = (profile) => ({ ...profile });

  const DEFAULT_CONFIG = Object.freeze({
    apiProvider: 'openai-compatible', // 'openai-compatible' | 'anthropic'
    apiUrl: '',
    apiModel: '',
    apiKey: '',
    directTemp: 0.7,
    maxOutputTokens: 4096, // required for Anthropic; unused by OpenAI-compat body
    lengthEnabled: false,
    lengthPct: 0,
    ctxTokens: 8192,
    // Step 5: opt-in full auto-save after splice. Default false
    // (manual-review path). Surfaced in Settings as of v0.5.2.
    autoApply: false,
  });

  // ---------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------

  const state = {
    currentUrl: location.href,
    popupEl: null,
    modalEl: null,
    customModalEl: null,
    profileEditEl: null,
    ledgerEl: null,
    selection: null,
    config: { ...DEFAULT_CONFIG },
    profiles: STYLE_PROFILES.map(cloneProfile),
    customs: [],
    currentProfileId: DEFAULT_PROFILE_ID,
    hasStoredPopupPosition: false,
    popupSize: null,
    isLoading: false,
    lastResult: '',
    rewriteGeneration: 0, // bumped on new selection / cancel / route change / new rewrite
    ledger: null,         // active ledger: { key, profileId, instruction?, orig, slices:[...], createdAt }
    ledgerXhr: null,      // GM_xmlhttpRequest handle for in-flight slice call
    ledgerBusy: false,    // true while a slice is in flight
    applyBusy: false,     // true while Apply is wiring up the edit panel
    applyEditBtn: null,   // Edit button clicked by the latest Apply (for Cancel)
    applyTextarea: null,  // textarea opened by the latest Apply (scoped dismiss/scroll)
    bodyObserver: null,
    urlPollTimer: null,
  };

  // ---------------------------------------------------------------------
  // Tiny utilities
  // ---------------------------------------------------------------------

  const log = (...args) => {
    if (DEBUG) console.log(`[${SCRIPT_ID}]`, ...args);
  };

  const debounce = (fn, ms) => {
    let timer = null;
    return (...args) => {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => fn(...args), ms);
    };
  };

  // Wait for a matching element. Options:
  //   root           — query root (default document)
  //   rejectExisting — Set of nodes to ignore (prefer a newly mounted match)
  // Timeout always fires via setTimeout even if the DOM goes quiet.
  const waitForElement = (selector, timeoutMs = 5000, opts = {}) =>
    new Promise((resolve) => {
      const root = opts.root || document;
      const rejectExisting = opts.rejectExisting || null;
      const queryRoot = root.querySelectorAll ? root : document;

      const match = () => {
        const list = Array.from(queryRoot.querySelectorAll(selector));
        if (rejectExisting && rejectExisting.size) {
          return list.find((el) => !rejectExisting.has(el)) || null;
        }
        return list[0] || null;
      };

      const found = match();
      if (found) return resolve(found);

      let settled = false;
      const finish = (el) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        observer.disconnect();
        resolve(el);
      };

      const timer = setTimeout(() => finish(null), timeoutMs);
      const observer = new MutationObserver(() => {
        const el = match();
        if (el) finish(el);
      });
      const observeTarget = root === document || root === document.documentElement
        ? document.body
        : (root.nodeType === 1 ? root : document.body);
      observer.observe(observeTarget || document.body, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    });

  // ---------------------------------------------------------------------
  // Text helpers (ported from Marinara-Rewrite's extension.js)
  // ---------------------------------------------------------------------

  // Word count with a light CJK fallback (Marinara lines 569-575).
  const wc = (s) => {
    const trimmed = String(s || '').trim();
    const words = trimmed.split(/\s+/).filter(Boolean);
    if (words.length < 3 && trimmed.length > 10) return Math.ceil(trimmed.length / 2);
    return words.length;
  };

  // Rough token estimate: ~4 chars/token (Marinara line 1454). Always shown
  // with a leading "~" by callers — never read as authoritative.
  const tokest = (str) => (str ? Math.ceil(String(str).length / 4) : 0);

  // djb2 hash → base36 (Marinara line 1841). Used for ledger keys.
  const strHash = (s) => {
    let h = 5381;
    for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
    return (h >>> 0).toString(36);
  };

  // Slice budget: max chars per slice is roughly ctxTokens/6 * 4. Floor of
  // 256 tokens / 1024 chars to keep tiny-context models safe (Marinara 1809).
  const sliceBudget = () => {
    const tokens = (state.config.ctxTokens > 0 ? state.config.ctxTokens : 8192);
    return Math.max(256, Math.floor(tokens / 6));
  };

  // Split a text block on sentence boundaries, breaking any single sentence
  // longer than maxChars into hard chunks (Marinara 1810-1819).
  const splitToSize = (text, maxChars) => {
    const sentences = text.match(/[^.!?]*[.!?]+\s*|[^.!?]+$/g) || [text];
    const out = [];
    let cur = '';
    sentences.forEach((s) => {
      while (s.length > maxChars) {
        if (cur) { out.push(cur); cur = ''; }
        out.push(s.slice(0, maxChars));
        s = s.slice(maxChars);
      }
      if (cur && (cur + s).length > maxChars) { out.push(cur); cur = s; }
      else { cur += s; }
    });
    if (cur) out.push(cur);
    return out.length ? out : [text];
  };

  // Window a long text into slices around paragraph boundaries, falling back
  // to sentence splitting within oversized paragraphs (Marinara 1820-1832).
  const windowText = (text, maxTokens) => {
    const maxChars = Math.max(400, maxTokens * 4);
    const units = [];
    const sepRe = /\n[ \t]*\n[ \t\n]*/g;
    let last = 0;
    let mm;
    while ((mm = sepRe.exec(text)) !== null) {
      units.push({ text: text.slice(last, mm.index), sep: mm[0] });
      last = sepRe.lastIndex;
    }
    units.push({ text: text.slice(last), sep: '' });
    const slices = [];
    units.forEach((u) => {
      if (u.text.length <= maxChars) { slices.push(u); return; }
      const parts = splitToSize(u.text, maxChars);
      for (let i = 0; i < parts.length; i++) {
        slices.push({ text: parts[i], sep: i === parts.length - 1 ? u.sep : '' });
      }
    });
    return slices.filter((s) => s.text.length || s.sep.length);
  };

  // Strip wrapping straight / smart quote pairs the model sometimes adds
  // around the whole passage (Marinara 1833-1840).
  const stripWrapQuotes = (s) => {
    const openQ = s.match(/^["“‘«]/);
    const closeQ = s.match(/["”’»]$/);
    if (openQ && closeQ) {
      const pairs = { '"': '"', '“': '”', '‘': '’', '«': '»' };
      if (pairs[openQ[0]] === closeQ[0]) return s.slice(1, -1);
    }
    return s;
  };

  // JanitorAI stores/renders messages as markdown-ish text: a single \n is a
  // soft break and usually collapses after Edit→Save, while \n\n is a real
  // paragraph. Rewrite models (and our Result textarea with pre-wrap) make
  // "short blocks" with single newlines that look correct in the popup but
  // flatten into one/two paragraphs once Applied. Promote lone newlines
  // between non-empty lines to blank-line paragraph breaks so Apply keeps
  // the structure the user sees in Result.
  const normalizeNewlinesForJanitor = (text) => {
    if (text == null || text === '') return text;
    let out = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    // Repeat until stable so "a\nb\nc" becomes "a\n\nb\n\nc".
    let prev;
    do {
      prev = out;
      out = out.replace(/([^\n])\n([^\n])/g, '$1\n\n$2');
    } while (out !== prev);
    return out;
  };

  // ---------------------------------------------------------------------
  // Length-control helpers
  // ---------------------------------------------------------------------

  const computeLengthNote = (text) => {
    if (!state.config.lengthEnabled || !state.config.lengthPct) return '';
    const ow = wc(text);
    const target = Math.max(1, Math.round(ow * (1 + state.config.lengthPct / 100)));
    const lo = Math.max(1, Math.round(target * 0.85));
    const hi = Math.round(target * 1.15);
    return `\n\nLength: the original is ${ow} words; rewrite to approximately ${target} words (range ${lo}–${hi}).`;
  };

  const formatPct = (v) => (v >= 0 ? '+' : '') + v + '%';

  // ---------------------------------------------------------------------
  // Ledger persistence (ported from Marinara 1842-1854)
  // ---------------------------------------------------------------------

  const ledgerKeyFor = (text, profileId) => strHash(`${profileId}:${text}`);

  const loadLedgerIndex = () => {
    try {
      const raw = GM_getValue(LEDGER_INDEX_KEY, null);
      return raw && typeof raw === 'object' ? raw : {};
    } catch (_) { return {}; }
  };

  const saveLedgerIndex = (idx) => {
    try { GM_setValue(LEDGER_INDEX_KEY, idx); } catch (err) { log('failed to save ledger index:', err); }
  };

  const saveLedger = (key, ledger) => {
    try {
      GM_setValue(LEDGER_PREFIX + key, JSON.stringify(ledger));
      const idx = loadLedgerIndex();
      idx[key] = ledger.createdAt || Date.now();
      // Cap at MAX_LEDGERS; drop oldest by createdAt.
      const keys = Object.keys(idx);
      if (keys.length > MAX_LEDGERS) {
        keys.sort((a, b) => idx[a] - idx[b]);
        while (keys.length > MAX_LEDGERS) {
          const drop = keys.shift();
          delete idx[drop];
          try { GM_setValue(LEDGER_PREFIX + drop, null); } catch (_) { /* ignore */ }
        }
      }
      saveLedgerIndex(idx);
    } catch (err) { log('failed to save ledger:', err); }
  };

  const loadLedger = (key) => {
    try {
      const raw = GM_getValue(LEDGER_PREFIX + key, null);
      if (!raw) return null;
      return typeof raw === 'string' ? JSON.parse(raw) : raw;
    } catch (_) { return null; }
  };

  const clearLedger = (key) => {
    try { GM_setValue(LEDGER_PREFIX + key, null); } catch (_) { /* ignore */ }
    const idx = loadLedgerIndex();
    delete idx[key];
    saveLedgerIndex(idx);
  };

  // Build a small "this is one slice" context note (Marinara 1856-1865).
  const ledgerContextNote = (ledger, i) => {
    const before = i > 0 ? ledger.slices[i - 1].text : '';
    const after = i < ledger.slices.length - 1 ? ledger.slices[i + 1].text : '';
    const parts = [];
    if (before) parts.push('Preceding section (end): …' + before.slice(-300));
    if (after) parts.push('Following section (start): ' + after.slice(0, 300) + '…');
    return parts.length
      ? '<context note="Surrounding sections — reference only, do not rewrite.">\n' + parts.join('\n\n') + '\n</context>'
      : '';
  };

  // ---------------------------------------------------------------------
  // Config persistence
  // ---------------------------------------------------------------------

  const loadConfig = () => {
    try {
      const raw = GM_getValue(CONFIG_KEY, null);
      if (!raw) return { ...DEFAULT_CONFIG };
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const cfg = { ...DEFAULT_CONFIG, ...parsed };
      // Sanitize / migrate fields. Legacy configs without apiProvider stay
      // on openai-compatible.
      cfg.apiProvider = normalizeProvider(cfg.apiProvider);
      cfg.lengthEnabled = !!cfg.lengthEnabled;
      cfg.lengthPct = Number.isFinite(cfg.lengthPct) ? Math.max(-99, Math.min(1000, Math.round(cfg.lengthPct))) : 0;
      cfg.ctxTokens = Number.isFinite(cfg.ctxTokens) ? Math.max(1024, Math.min(1000000, Math.round(cfg.ctxTokens))) : 8192;
      cfg.maxOutputTokens = clampMaxOutputTokens(cfg.maxOutputTokens);
      cfg.autoApply = !!cfg.autoApply;
      return cfg;
    } catch (err) {
      log('failed to load config, using defaults:', err);
      return { ...DEFAULT_CONFIG };
    }
  };

  const saveConfig = (cfg) => {
    try { GM_setValue(CONFIG_KEY, JSON.stringify(cfg)); }
    catch (err) { log('failed to save config:', err); }
  };

  const sanitizeProfiles = (value) => {
    if (!Array.isArray(value)) return null;
    const seen = new Set();
    const clean = [];
    value.forEach((profile) => {
      if (!profile || typeof profile !== 'object') return;
      const id = typeof profile.id === 'string' ? profile.id.trim() : '';
      const label = typeof profile.label === 'string' ? profile.label.trim() : '';
      const instruction = typeof profile.instruction === 'string' ? profile.instruction.trim() : '';
      if (!id || !label || !instruction || seen.has(id)) return;
      seen.add(id);
      clean.push({ id, label, instruction });
    });
    return clean.length ? clean : null;
  };

  const loadProfiles = () => {
    try {
      const raw = GM_getValue(PROFILE_DATA_KEY, null);
      if (!raw) return STYLE_PROFILES.map(cloneProfile);
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      return sanitizeProfiles(parsed) || STYLE_PROFILES.map(cloneProfile);
    } catch (err) {
      log('failed to load profiles, using defaults:', err);
      return STYLE_PROFILES.map(cloneProfile);
    }
  };

  const saveProfiles = () => {
    try { GM_setValue(PROFILE_DATA_KEY, JSON.stringify(state.profiles)); }
    catch (err) { log('failed to save profiles:', err); }
  };

  const loadCustoms = () => {
    try {
      const raw = GM_getValue(CUSTOMS_KEY, null);
      if (!raw) return [];
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      if (!Array.isArray(parsed)) return [];
      return parsed
        .filter((entry) => typeof entry === 'string' && entry.trim())
        .map((entry) => entry.trim())
        .slice(0, MAX_CUSTOMS);
    } catch (err) {
      log('failed to load customs:', err);
      return [];
    }
  };

  const saveCustoms = () => {
    try { GM_setValue(CUSTOMS_KEY, JSON.stringify(state.customs.slice(0, MAX_CUSTOMS))); }
    catch (err) { log('failed to save customs:', err); }
  };

  const rememberCustomPrompt = (instruction) => {
    const value = (instruction || '').trim();
    if (!value) return;
    state.customs = [value, ...state.customs.filter((entry) => entry !== value)].slice(0, MAX_CUSTOMS);
    saveCustoms();
  };

  const loadLastProfile = () => {
    try {
      const raw = GM_getValue(PROFILE_KEY, null);
      if (raw && state.profiles.some((profile) => profile.id === raw)) return raw;
    } catch (_) { /* fall through */ }
    if (state.profiles.some((profile) => profile.id === DEFAULT_PROFILE_ID)) {
      return DEFAULT_PROFILE_ID;
    }
    return state.profiles[0] ? state.profiles[0].id : DEFAULT_PROFILE_ID;
  };

  const saveLastProfile = (id) => {
    try { GM_setValue(PROFILE_KEY, id); } catch (_) { /* ignore */ }
  };

  // ---------------------------------------------------------------------
  // Selection-to-message detection (Step 5 — per-message mapping)
  // ---------------------------------------------------------------------

  // Walk up from a Range's startContainer / commonAncestor and return the
  // nearest ancestor that is a per-message container (the obfuscated-class
  // <li class*="messageDisplayWrapper">). Returns null if the range is not
  // inside a message body.
  //
  // Verified against a live JanitorAI chat: each message is exactly
  // one such LI; each LI contains exactly one Edit button; the LI is the
  // unique lowest common ancestor for any selection whose start and end
  // both fall inside the same message's paragraphs. A selection spanning
  // two messages would have an LI on each side and we don't currently
  // support that — the selection listener is already gated to selections
  // inside a single message context (see findMessageContext below), so
  // it's a non-issue for the popup flow.
  const findMessageContainerForRange = (range) => {
    if (!range) return null;
    const seeds = [];
    if (range.startContainer && range.startContainer.parentElement) {
      const startEl = range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
      if (startEl) seeds.push(startEl);
    }
    if (range.commonAncestorContainer && range.commonAncestorContainer !== range.startContainer) {
      const ca = range.commonAncestorContainer;
      const caEl = ca.nodeType === 1 ? ca : ca.parentElement;
      if (caEl) seeds.push(caEl);
    }
    if (range.endContainer && range.endContainer.parentElement && range.endContainer !== range.startContainer) {
      const endEl = range.endContainer.nodeType === 1 ? range.endContainer : range.endContainer.parentElement;
      if (endEl) seeds.push(endEl);
    }
    for (const seed of seeds) {
      let el = seed;
      while (el && el !== document.body) {
        if (
          el.tagName === 'LI' &&
          typeof el.className === 'string' &&
          el.className.indexOf('messageDisplayWrapper') !== -1
        ) {
          // Also sanity-check: this LI must own an Edit button. If not,
          // it's a messageWrapper-shaped element that isn't actually a
          // bot-message LI (e.g. nested wrapper), so keep walking.
          if (typeof el.querySelector === 'function' && el.querySelector(SELECTORS.editButton)) return el;
        }
        el = el.parentElement;
      }
    }
    return null;
  };

  // Legacy gate used by evaluateSelection to decide whether a selection is
  // "in a message we can rewrite." Returns the LI message container if
  // the selection is inside a message bubble (and not inside the
  // composer), else null. Implementation now goes through
  // findMessageContainerForRange, which gives us the actual per-message LI
  // — callers further down the line (Apply) rely on this being the real
  // message container, not just any ancestor that happens to contain an
  // edit button.
  const findMessageContext = (anchorEl) => {
    if (!anchorEl || !anchorEl.closest) return null;
    // Composer / non-message textareas must never open the rewrite popup.
    if (
      anchorEl.closest(SELECTORS.chatComposerTextarea) ||
      anchorEl.closest(SELECTORS.chatComposer) ||
      anchorEl.closest(SELECTORS.userTextarea)
    ) {
      return null;
    }
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount) {
      const li = findMessageContainerForRange(sel.getRangeAt(0));
      if (li) return li;
    }
    // Restricted fallback: only a real messageDisplayWrapper LI with an
    // Edit button. Do NOT walk up to any ancestor that merely contains an
    // Edit elsewhere (that path bound the whole chat layout from composer
    // selections).
    let el = anchorEl;
    while (el && el !== document.body) {
      if (
        el.tagName === 'LI' &&
        typeof el.className === 'string' &&
        el.className.indexOf('messageDisplayWrapper') !== -1 &&
        typeof el.querySelector === 'function' &&
        el.querySelector(SELECTORS.editButton)
      ) {
        return el;
      }
      el = el.parentElement;
    }
    return null;
  };

  // ---------------------------------------------------------------------
  // Splice helpers defined above (createSpliceApi); sleep / React write below
  // ---------------------------------------------------------------------

  const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

  // Set a textarea's value and notify React from JanitorAI's page realm.
  // A userscript-sandbox event can update the DOM without updating the
  // editor's closure state; Save then uses the old message. Always invoke
  // the attached handlers after dispatching page-native events so DOM and
  // editor state agree.
  const setTextareaValueReactSafe = (textarea, value) => {
    const pageWindow = typeof unsafeWindow !== 'undefined' ? unsafeWindow : window;
    const TextareaCtor = pageWindow.HTMLTextAreaElement || HTMLTextAreaElement;
    const EventCtor = pageWindow.Event || Event;
    const InputEventCtor = pageWindow.InputEvent || InputEvent;
    const desc = Object.getOwnPropertyDescriptor(TextareaCtor.prototype, 'value');
    if (!desc || typeof desc.set !== 'function') {
      throw new Error('Native textarea value setter unavailable.');
    }
    const protoSet = desc.set;

    const fireReactEvents = (previousValue) => {
      // React suppresses onChange if its private tracker already equals the
      // DOM value. Restore the previous value so ChangeEventPlugin sees a
      // real transition when the synthetic input event bubbles.
      try {
        if (textarea._valueTracker && typeof textarea._valueTracker.setValue === 'function') {
          textarea._valueTracker.setValue(previousValue);
        }
      } catch (_) { /* ignore */ }

      try {
        textarea.dispatchEvent(new InputEventCtor('input', {
          bubbles: true,
          cancelable: true,
          composed: true,
          inputType: 'insertText',
          data: value,
        }));
      } catch (_) {
        textarea.dispatchEvent(new EventCtor('input', { bubbles: true, composed: true }));
      }
      textarea.dispatchEvent(new EventCtor('change', { bubbles: true, composed: true }));
    };

    const invokeAttachedReactHandlers = () => {
      // React stores current element props under an implementation-specific
      // __reactProps$ key. JanitorAI's edit field currently uses onChange for
      // editor state and onInput for its debounced auto-resize.
      try {
        const key = Object.getOwnPropertyNames(textarea)
          .find((name) => name.startsWith('__reactProps$'));
        const props = key ? textarea[key] : null;
        if (!props) return false;
        let invoked = false;
        const makeEvent = (type) => ({
          type,
          target: textarea,
          currentTarget: textarea,
          nativeEvent: null,
          bubbles: true,
          cancelable: true,
          defaultPrevented: false,
          preventDefault() { this.defaultPrevented = true; },
          stopPropagation() {},
          persist() {},
        });
        if (typeof props.onChange === 'function') {
          props.onChange(makeEvent('change'));
          invoked = true;
        }
        if (typeof props.onInput === 'function') {
          props.onInput(makeEvent('input'));
          invoked = true;
        }
        return invoked;
      } catch (err) {
        log('React handler synchronization failed:', err);
        return false;
      }
    };

    const write = () => {
      try { textarea.focus(); } catch (_) { /* ignore */ }
      const previousValue = textarea.value;
      protoSet.call(textarea, value);
      fireReactEvents(previousValue);
      const synchronizedReact = invokeAttachedReactHandlers();
      // JanitorAI's edit field can use white-space that collapses breaks
      // visually even when \n is present in .value — force pre-wrap so
      // short paragraphs stay visible while reviewing.
      try {
        textarea.style.setProperty('white-space', 'pre-wrap', 'important');
        textarea.style.setProperty('overflow-wrap', 'break-word', 'important');
      } catch (_) { /* ignore */ }
      return synchronizedReact;
    };
    const synchronizedReact = write();
    return { write, synchronizedReact };
  };

  const countNewlines = (text) => ((String(text || '').match(/\n/g)) || []).length;

  const wantFromTrace = (trace) => (trace && trace.length ? (trace[0].wantNewlines || 0) : 0);

  // Keep re-applying the spliced value if React/Grammarly reverts it. If
  // normal events do not hold, repeat both the page-native event and direct
  // handler synchronization before claiming success. Optional trace callback
  // receives each checkpoint so the popup can show what actually happened.
  const persistTextareaValue = async (textarea, value, trace) => {
    const emit = (entry) => { if (typeof trace === 'function') trace(entry); };
    const controls = setTextareaValueReactSafe(textarea, value);
    emit({ step: 'initial', valueLength: textarea.value.length, valueMatches: textarea.value === value, wantNewlines: countNewlines(value), gotNewlines: countNewlines(textarea.value), synchronized: controls.synchronizedReact });
    const want = countNewlines(value);
    const delays = [0, 50, 120, 250, 500, 1000, 1500];
    let synchronizedReact = controls.synchronizedReact;
    for (let i = 0; i < delays.length; i++) {
      if (delays[i]) await sleep(delays[i]);
      const before = textarea.value;
      if (before !== value || countNewlines(before) < want) {
        const result = controls.write();
        synchronizedReact = result || synchronizedReact;
        emit({ step: 'retry', index: i, delayMs: delays[i], beforeLength: before.length, afterLength: textarea.value.length, valueMatches: textarea.value === value, wantNewlines: want, gotNewlines: countNewlines(textarea.value), synchronizedReact: result });
      } else {
        emit({ step: 'stable', index: i, delayMs: delays[i], valueMatches: true, wantNewlines: want, gotNewlines: countNewlines(textarea.value) });
      }
    }
    return {
      ok: textarea.value === value,
      gotNewlines: countNewlines(textarea.value),
      wantNewlines: want,
      synchronizedReact,
    };
  };

  // ---------------------------------------------------------------------
  // SPA awareness
  // ---------------------------------------------------------------------

  const abortInFlightModelCall = () => {
    if (state.ledgerXhr && typeof state.ledgerXhr.abort === 'function') {
      try { state.ledgerXhr.abort(); } catch (_) { /* ignore */ }
    }
    state.ledgerXhr = null;
  };

  // Invalidate in-flight rewrites and (optionally) clear Apply review state.
  // Callers that touch the popup should refresh Apply UI after this.
  const bumpRewriteGeneration = (opts = {}) => {
    state.rewriteGeneration += 1;
    abortInFlightModelCall();
    if (opts.clearApply !== false) {
      state.applyEditBtn = null;
      state.applyTextarea = null;
      state.applyBusy = false;
    }
    return state.rewriteGeneration;
  };

  const onRouteChange = () => {
    log('route change ->', state.currentUrl);
    bumpRewriteGeneration();
    state.selection = null;
    state.lastResult = '';
    if (state.popupEl) hidePopup();
    if (state.ledgerEl) hideLedgerView();
    state.ledger = null;
  };

  const initSpaAwareness = () => {
    if (!state.bodyObserver && document.body) {
      state.bodyObserver = new MutationObserver(() => {
        if (location.href !== state.currentUrl) {
          state.currentUrl = location.href;
          onRouteChange();
        }
      });
      state.bodyObserver.observe(document.body, { childList: true, subtree: true });
    }
    if (!state.urlPollTimer) {
      state.urlPollTimer = setInterval(() => {
        if (location.href !== state.currentUrl) {
          state.currentUrl = location.href;
          onRouteChange();
        }
      }, 1000);
    }
  };

  // ---------------------------------------------------------------------
  // Profile helpers
  // ---------------------------------------------------------------------

  const getProfile = (id) =>
    state.profiles.find((profile) => profile.id === id) ||
    state.profiles[0] ||
    STYLE_PROFILES[0];

  const setProfile = (id) => {
    if (!state.profiles.some((profile) => profile.id === id)) return;
    state.currentProfileId = id;
    saveLastProfile(id);
    if (state.popupEl) {
      state.popupEl.querySelectorAll(`.${SCRIPT_ID}-profile-btn`).forEach((btn) => {
        btn.dataset.active = btn.dataset.profile === id ? 'true' : 'false';
      });
    }
  };

  const renderProfileButtons = () => {
    if (!state.popupEl) return;
    const grid = state.popupEl.querySelector(`.${SCRIPT_ID}-profiles`);
    if (!grid) return;
    grid.replaceChildren();
    state.profiles.forEach((profile) => {
      const button = document.createElement('button');
      button.className = `${SCRIPT_ID}-profile-btn`;
      button.type = 'button';
      button.setAttribute('role', 'radio');
      button.dataset.profile = profile.id;
      button.dataset.active = 'false';
      button.setAttribute('aria-checked', 'false');
      button.title = `${profile.instruction}\n\nRight-click to edit or delete.`;
      button.textContent = profile.label;
      grid.appendChild(button);
    });
    syncProfileButtons();
  };

  const deleteProfileById = (id) => {
    const profile = state.profiles.find((entry) => entry.id === id);
    if (!profile) return;
    if (!window.confirm(`Delete profile "${profile.label}"?`)) return;
    state.profiles = state.profiles.filter((entry) => entry.id !== id);
    saveProfiles();
    if (state.currentProfileId === id) {
      const next = state.profiles[0];
      if (next) setProfile(next.id);
      else state.currentProfileId = DEFAULT_PROFILE_ID;
    }
    renderProfileButtons();
    setStatus(`Deleted "${profile.label}".`, 'ok');
  };

  const resetBuiltInProfiles = () => {
    if (!window.confirm('Reset all 13 built-in profiles to their original names and instructions? Custom profiles will be kept.')) {
      return;
    }

    const defaultsById = new Map(STYLE_PROFILES.map((profile) => [profile.id, profile]));
    const foundBuiltIns = new Set();
    const merged = state.profiles.map((profile) => {
      const original = defaultsById.get(profile.id);
      if (!original) return profile;
      foundBuiltIns.add(profile.id);
      return cloneProfile(original);
    });
    STYLE_PROFILES.forEach((profile) => {
      if (!foundBuiltIns.has(profile.id)) merged.push(cloneProfile(profile));
    });

    state.profiles = merged;
    saveProfiles();
    renderProfileButtons();
    setStatus('Built-in profiles reset to defaults.', 'ok');
  };

  const configIsComplete = () => isConfigComplete(state.config);

  const incompleteConfigMessage = () =>
    validateConfig(state.config) || 'Open Settings (⚙) to configure the API.';

  // ---------------------------------------------------------------------
  // Status / result helpers
  // ---------------------------------------------------------------------

  const setStatus = (text, variant = 'idle') => {
    if (!state.popupEl) return;
    const el = state.popupEl.querySelector(`.${SCRIPT_ID}-status`);
    el.textContent = text || '';
    el.dataset.state = variant;
  };

  const setResult = (text) => {
    state.lastResult = normalizeNewlinesForJanitor(text || '') || '';
    if (!state.popupEl) return;
    const ta = state.popupEl.querySelector(`.${SCRIPT_ID}-result`);
    const copy = state.popupEl.querySelector(`.${SCRIPT_ID}-copy`);
    ta.value = state.lastResult;
    ta.dataset.empty = state.lastResult ? 'false' : 'true';
    copy.disabled = !state.lastResult;
    if (typeof refreshApplyEnabled === 'function') refreshApplyEnabled();
  };

  const setLoading = (loading) => {
    state.isLoading = !!loading;
    if (!state.popupEl) return;
    const rewrite = state.popupEl.querySelector(`.${SCRIPT_ID}-rewrite`);
    const enabled = !loading && configIsComplete() && !!state.selection;
    rewrite.disabled = !enabled;
    rewrite.textContent = loading ? 'Rewriting…' : 'Rewrite';
  };

  // ---------------------------------------------------------------------
  // Model call (provider-aware)
  // ---------------------------------------------------------------------

  // User prompt template. The single-rewrite path and the ledger-slice path
  // both go through this — the slice variant appends a "this is one section"
  // hint and an optional context-note prefix; lengthNote is appended to the
  // task line in both cases (Marinara 1725-1729 / 1940-1943).
  const buildUserPrompt = (profile, text, opts = {}) => {
    const { lengthNote = '', contextNote = '', isSlice = false } = opts;
    const prefix = contextNote ? contextNote + '\n\n' : '';
    const tail = isSlice
      ? 'This is one section of a longer passage. Rewrite only the text inside <rewrite_this>, keeping continuity with the surrounding sections. Output the rewritten passage and nothing else.\n'
      : 'Rewrite only the text inside <rewrite_this>. Output the rewritten passage and nothing else.\n';
    return prefix +
      `Task: ${profile.instruction}${lengthNote}\n\n` +
      tail +
      `<rewrite_this>\n${text}\n</rewrite_this>`;
  };

  /**
   * Unified transport for rewrite + Refine. Branches on apiProvider via
   * the inlined provider adapters. Resolves to the model text string.
   * When Anthropic hits max_tokens, appends a truncation notice.
   */
  const callProvider = ({ systemPrompt, userContent, stashXhr = false, networkHint = '' }) =>
    new Promise((resolve, reject) => {
      const cfgErr = validateConfig(state.config);
      if (cfgErr) {
        reject(new Error(cfgErr));
        return;
      }
      const provider = normalizeProvider(state.config.apiProvider);
      const endpoint = buildEndpoint(provider, state.config.apiUrl);
      if (!endpoint) {
        reject(new Error('Invalid API URL.'));
        return;
      }
      const headers = buildHeaders(provider, state.config.apiKey);
      const reqBody = buildRequestBody({
        provider,
        model: state.config.apiModel,
        system: systemPrompt,
        user: userContent,
        temperature: typeof state.config.directTemp === 'number' ? state.config.directTemp : 0.7,
        maxOutputTokens: state.config.maxOutputTokens,
      });

      log('POST', provider, endpoint, 'model=', reqBody.model);

      const xhr = GM_xmlhttpRequest({
        method: 'POST',
        url: endpoint,
        headers,
        data: JSON.stringify(reqBody),
        timeout: REQUEST_TIMEOUT_MS,
        onload: (response) => {
          try {
            const raw = response.responseText || '';
            let j;
            try {
              j = JSON.parse(raw);
            } catch (parseErr) {
              const snippet = raw.replace(/\s+/g, ' ').trim().slice(0, 160);
              reject(new Error(
                'Could not parse response JSON (HTTP ' + (response.status || '?') + ')' +
                (snippet ? ': ' + snippet : ': ' + (parseErr && parseErr.message ? parseErr.message : String(parseErr))) +
                '\nCheck API URL ends up as …/v1/messages (e.g. MiniMax base https://api.minimax.io/anthropic).'
              ));
              return;
            }
            const parsed = parseResponse(provider, j, response.status);
            if (!parsed.ok) {
              reject(new Error(parsed.error));
              return;
            }
            let text = parsed.text;
            if (parsed.truncated) {
              text += '\n\n[Note: output was truncated by max_tokens — raise Max output tokens in Settings and retry.]';
            }
            resolve(text);
          } catch (err) {
            reject(new Error(err.message || String(err)));
          }
        },
        onerror: (err) => {
          reject(new Error(
            'Network error reaching endpoint' +
            (err && (err.error || err.details) ? ': ' + (err.error || err.details) : '.') +
            (networkHint || '')
          ));
        },
        ontimeout: () => {
          reject(new Error(`Request timed out after ${REQUEST_TIMEOUT_MS / 1000}s.`));
        },
      });
      if (stashXhr) state.ledgerXhr = xhr;
    });

  const callModel = ({ profileId, text, lengthNote = '', contextNote = '', isSlice = false, instruction = null }) => {
    const profile = instruction
      ? { id: 'custom', label: 'Custom', instruction }
      : getProfile(profileId);
    const userContent = buildUserPrompt(profile, text, { lengthNote, contextNote, isSlice });
    const ollamaHint = normalizeProvider(state.config.apiProvider) === PROVIDER_OPENAI
      ? '\nIf using Ollama, set OLLAMA_ORIGINS=* and restart it.'
      : '';
    return callProvider({
      systemPrompt: SYSTEM_PROMPT,
      userContent,
      stashXhr: true,
      networkHint: ollamaHint,
    });
  };

  // Generic chat completion for Refine / non-rewrite helpers.
  const callInference = (systemPrompt, userContent) =>
    callProvider({ systemPrompt, userContent, stashXhr: true });

  // ---------------------------------------------------------------------
  // Action handlers
  // ---------------------------------------------------------------------

  const onRewrite = () => {
    if (state.isLoading) return;
    if (!state.selection || !state.selection.text) return;
    if (!configIsComplete()) {
      setStatus(incompleteConfigMessage(), 'error');
      return;
    }
    const text = state.selection.text;
    const profileId = state.currentProfileId;
    if (tokest(text) > sliceBudget()) {
      runLedgerRewrite(profileId, text);
    } else {
      runSingleRewrite(profileId, text);
    }
  };

  const runRewriteWithInstruction = (instruction) => {
    if (state.isLoading) return;
    if (!state.selection || !state.selection.text) {
      setStatus('Select text in a message first.', 'error');
      return;
    }
    if (!configIsComplete()) {
      setStatus(incompleteConfigMessage(), 'error');
      return;
    }
    const text = state.selection.text;
    if (tokest(text) > sliceBudget()) {
      runLedgerRewrite('custom', text, instruction);
    } else {
      runSingleRewrite('custom', text, instruction);
    }
  };

  const runSingleRewrite = async (profileId, text, instruction = null) => {
    const gen = bumpRewriteGeneration({ clearApply: false });
    setResult('');
    setLoading(true);
    setStatus('Rewriting…', 'loading');
    try {
      const lengthNote = computeLengthNote(text);
      const result = await callModel({ profileId, text, lengthNote, instruction });
      if (gen !== state.rewriteGeneration) return; // superseded by newer selection/rewrite
      const cleaned = stripWrapQuotes(result.trim());
      setResult(cleaned);
      setStatus('', 'idle');
    } catch (err) {
      if (gen !== state.rewriteGeneration) return;
      log('rewrite failed:', err);
      setStatus(err.message || String(err), 'error');
    } finally {
      if (gen === state.rewriteGeneration) {
        setLoading(false);
        state.ledgerXhr = null;
      }
    }
  };

  const runLedgerRewrite = (profileId, text, instruction = null) => {
    bumpRewriteGeneration({ clearApply: false });
    const key = ledgerKeyFor(text, instruction ? `custom:${instruction}` : profileId);
    let ledger = loadLedger(key);
    if (
      !ledger ||
      ledger.profileId !== profileId ||
      ledger.orig !== text ||
      (ledger.instruction || null) !== (instruction || null)
    ) {
      const win = windowText(text, sliceBudget());
      ledger = {
        key,
        profileId,
        instruction: instruction || null,
        orig: text,
        slices: win.map((s) => ({ text: s.text, sep: s.sep, result: null, status: 'pending' })),
        createdAt: Date.now(),
      };
      saveLedger(key, ledger);
    }
    state.ledger = ledger;
    setResult('');
    ensureLedgerView();
    showLedgerView();
    renderLedgerView();
    processNextSlice();
  };

  const processNextSlice = () => {
    if (!state.ledger) return;
    const next = state.ledger.slices.findIndex((s) => s.status === 'pending' || s.status === 'error');
    if (next === -1) {
      assembleLedger();
      return;
    }
    processSlice(next);
  };

  const processSlice = (i) => {
    if (!state.ledger) return;
    const sl = state.ledger.slices[i];
    const total = state.ledger.slices.length;
    const profileId = state.ledger.profileId;
    const text = sl.text;
    const gen = state.rewriteGeneration;
    const ledgerRef = state.ledger;
    sl.status = 'running';
    saveLedger(state.ledger.key, state.ledger);
    renderLedgerView();
    setStatus(`Rewriting slice ${i + 1}/${total}…`, 'loading');

    const lengthNote = computeLengthNote(text);
    const contextNote = ledgerContextNote(state.ledger, i);

    callModel({
      profileId,
      text,
      lengthNote,
      contextNote,
      isSlice: true,
      instruction: state.ledger.instruction || null,
    })
      .then((raw) => {
        if (gen !== state.rewriteGeneration) return;
        if (!state.ledger || state.ledger !== ledgerRef || state.ledger.slices[i] !== sl) return;
        const cleaned = stripWrapQuotes(String(raw || '').trim());
        if (!cleaned) {
          sl.status = 'error';
        } else {
          sl.result = cleaned;
          sl.status = 'done';
        }
        saveLedger(state.ledger.key, state.ledger);
        state.ledgerXhr = null;
        renderLedgerView();
        const next = state.ledger.slices.findIndex((s) => s.status === 'pending' || s.status === 'error');
        if (next !== -1 && sl.status !== 'error') {
          processSlice(next);
        } else if (next === -1) {
          assembleLedger();
        } else {
          setStatus(`Slice ${i + 1} errored — use Retry to try again, or Skip to use the original text.`, 'error');
        }
      })
      .catch((err) => {
        if (gen !== state.rewriteGeneration) return;
        if (!state.ledger || state.ledger !== ledgerRef || state.ledger.slices[i] !== sl) return;
        sl.status = 'error';
        saveLedger(state.ledger.key, state.ledger);
        state.ledgerXhr = null;
        renderLedgerView();
        setStatus(`Slice ${i + 1} failed: ${err.message || String(err)}`, 'error');
      });
  };

  const assembleLedger = () => {
    if (!state.ledger) return;
    const assembled = state.ledger.slices
      .map((s) => (s.status === 'done' && s.result != null ? s.result : s.text) + s.sep)
      .join('');
    setResult(assembled);
    setStatus(`Ledger complete — ${state.ledger.slices.length} slices assembled.`, 'ok');
    clearLedger(state.ledger.key);
    state.ledger = null;
    hideLedgerView();
  };

  const onSliceRetry = (i) => {
    if (!state.ledger) return;
    const sl = state.ledger.slices[i];
    if (sl.status === 'running') return;
    sl.status = 'pending';
    saveLedger(state.ledger.key, state.ledger);
    renderLedgerView();
    processSlice(i);
  };

  const onSliceSkip = (i) => {
    if (!state.ledger) return;
    const sl = state.ledger.slices[i];
    if (sl.status === 'running') return;
    if (sl.status === 'skipped') {
      sl.status = sl.result != null ? 'done' : 'pending';
    } else {
      sl.status = 'skipped';
    }
    saveLedger(state.ledger.key, state.ledger);
    renderLedgerView();
    // If everything is now done or skipped (no pending/error), assemble.
    const open = state.ledger.slices.findIndex((s) => s.status === 'pending' || s.status === 'error' || s.status === 'running');
    if (open === -1) {
      assembleLedger();
    } else if (state.ledger.slices[i].status === 'pending') {
      // We just un-skipped a previously-done slice back to pending; advance.
      processNextSlice();
    }
  };

  const onLedgerCancel = () => {
    if (!state.ledger) return;
    bumpRewriteGeneration({ clearApply: false });
    // Mark any running slice back to pending so a resume can retry it.
    state.ledger.slices.forEach((sl) => { if (sl.status === 'running') sl.status = 'pending'; });
    saveLedger(state.ledger.key, state.ledger);
    setLoading(false);
    setStatus('Ledger cancelled — progress saved. Click Rewrite to resume.', 'error');
    hideLedgerView();
  };

  const onCopy = async () => {
    if (!state.lastResult) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(state.lastResult);
        setStatus('Copied to clipboard.', 'ok');
      } else {
        const ta = state.popupEl && state.popupEl.querySelector(`.${SCRIPT_ID}-result`);
        if (ta) {
          ta.focus();
          ta.select();
          setStatus('Clipboard API unavailable — text selected, press Ctrl+C / Cmd+C.', 'ok');
        }
      }
    } catch (err) {
      const ta = state.popupEl && state.popupEl.querySelector(`.${SCRIPT_ID}-result`);
      if (ta) {
        ta.focus();
        ta.select();
        setStatus('Clipboard write blocked — text selected, press Ctrl+C / Cmd+C.', 'error');
      } else {
        setStatus('Copy failed: ' + (err.message || String(err)), 'error');
      }
    }
  };

  // ---------------------------------------------------------------------
  // Apply action (Step 5 — splice rewritten result into the message via
  // Edit → save). Manual-review by default; auto-apply gated by config.
  // ---------------------------------------------------------------------

  const setApplyStatus = (text, variant = 'idle') => {
    if (!state.popupEl) return;
    const el = state.popupEl.querySelector(`.${SCRIPT_ID}-apply-status`);
    if (!el) return;
    el.textContent = text || '';
    el.dataset.state = variant;
  };

  const setApplySplicePreview = (fullText) => {
    if (!state.popupEl) return;
    const el = state.popupEl.querySelector(`.${SCRIPT_ID}-apply-splice`);
    if (!el) return;
    el.value = fullText || '';
    el.dataset.empty = fullText ? 'false' : 'true';
  };

  const refreshApplyEnabled = () => {
    if (!state.popupEl) return;
    const apply = state.popupEl.querySelector(`.${SCRIPT_ID}-apply`);
    if (!apply) return;
    const enabled =
      !state.applyBusy &&
      !state.isLoading &&
      !!state.lastResult &&
      !!state.selection &&
      !!state.selection.messageEl;
    apply.disabled = !enabled;
  };

  const refreshReviewDiscardVisible = () => {
    if (!state.popupEl) return;
    const wrap = state.popupEl.querySelector(`.${SCRIPT_ID}-apply-review-wrap`);
    if (!wrap) return;
    wrap.dataset.visible = state.applyEditBtn ? 'true' : 'false';
    wrap.style.display = state.applyEditBtn ? 'flex' : 'none';
  };

  const scrollToActiveEditPanel = () => {
    const ta = state.applyTextarea || document.querySelector(SELECTORS.autoResizeTextarea);
    if (!ta) return;
    ta.scrollIntoView({ block: 'center', behavior: 'instant' });
  };

  // Try to dismiss the open JanitorAI edit panel by clicking its Cancel
  // button (preferred — keeps the message untouched). Falls back to an
  // Escape keypress on the textarea.
  const dismissOpenEditPanel = () => {
    const ta = state.applyTextarea;
    const scope = (ta && ta.closest && (ta.closest(SELECTORS.messageWrapper) || ta.parentElement)) || null;
    const cancelBtn = scope
      ? scope.querySelector(SELECTORS.cancelButton)
      : document.querySelector(SELECTORS.cancelButton);
    if (cancelBtn) {
      try { cancelBtn.click(); return true; } catch (_) { /* ignore */ }
    }
    const target = ta || document.querySelector(SELECTORS.autoResizeTextarea);
    if (target) {
      try {
        target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        return true;
      } catch (_) { /* ignore */ }
    }
    return false;
  };

  const onDiscardSplice = () => {
    dismissOpenEditPanel();
    state.applyEditBtn = null;
    state.applyTextarea = null;
    setApplySplicePreview('');
    setApplyStatus('Splice discarded.', 'ok');
    refreshReviewDiscardVisible();
    refreshApplyEnabled();
  };

  // The actual Apply flow. Single-message, single-selection. Trusts the
  // selection's bound messageEl (LI) — never re-queries the global last
  // message, never relies on index position.
  const onApply = async () => {
    if (state.applyBusy || state.isLoading) return;
    if (!state.selection || !state.selection.messageEl) return;
    if (!state.lastResult) return;
    if (!state.selection.text || !state.selection.text.length) return;
    if (state.applyEditBtn) return; // a splice is already awaiting review

    state.applyBusy = true;
    refreshApplyEnabled();
    setApplyStatus('Opening edit panel…', 'loading');
    setApplySplicePreview('');

    const replacement = normalizeNewlinesForJanitor(state.lastResult);
    const messageEl = state.selection.messageEl;
    const selectedText = state.selection.text;
    const preexistingTextareas = new Set(
      Array.from(document.querySelectorAll(SELECTORS.autoResizeTextarea))
    );
    const preexistingSaves = new Set(
      Array.from(document.querySelectorAll(SELECTORS.confirmButton))
    );
    // 1) Find the Edit button on the BOUND message, not globally. If the
    //    message has scrolled out of view or the LI was unmounted by a
    //    React re-render, this fails before we touch anything else.
    const editBtn = messageEl.querySelector(SELECTORS.editButton);
    if (!editBtn) {
      setApplyStatus(
        'Edit button not found on the highlighted message. Try scrolling it back into view and re-highlighting.',
        'error'
      );
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }

    // 2) Click edit. The 600ms wait is empirical from the v0.4.0 live
    //    test; waitForElement is the real safety net.
    try {
      editBtn.click();
    } catch (err) {
      setApplyStatus('Could not click Edit: ' + (err && err.message ? err.message : String(err)), 'error');
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }
    await sleep(600);

    // Prefer a newly mounted textarea inside the bound message; fall back
    // to any newly mounted edit textarea in the document (edit UI may
    // portal outside the LI).
    let ta = await waitForElement(SELECTORS.autoResizeTextarea, 5000, {
      root: messageEl,
      rejectExisting: preexistingTextareas,
    });
    if (!ta) {
      ta = await waitForElement(SELECTORS.autoResizeTextarea, 5000, {
        root: document,
        rejectExisting: preexistingTextareas,
      });
    }
    if (!ta) {
      setApplyStatus('Edit panel didn\'t appear within 5 seconds.', 'error');
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }
    // Give React a moment to populate the textarea with the real
    // message source. Without this, ta.value can occasionally be empty
    // or stale on slow loads; the splice would no-op or hit the wrong
    // span. up to ~800ms total.
    let attempts = 0;
    while (attempts < 10 && (!ta.value || !ta.value.length)) {
      await sleep(80);
      attempts++;
    }

    const source = ta.value;
    if (!source || !source.length) {
      setApplyStatus('Edit panel opened but no message source was loaded. Try again.', 'error');
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }

    // 3) Splice. Uniqueness is enforced; ambiguity / not-found / empty
    //    are surfaced as inline errors instead of partial writes.
    const spl = spliceIntoSource(source, selectedText, replacement);
    if (!spl.ok) {
      let msg;
      if (spl.err === 'not_found') {
        msg = 'Highlighted text wasn\'t found in the message source. The message may have been edited since you selected, or the selection crosses markdown in a way we couldn\'t map \u2014 close the edit panel (Esc) and re-highlight a cleaner span.';
      } else if (spl.err === 'ambiguous') {
        msg = 'Highlighted text appears ' + spl.count + ' times in the message. Edit manually to choose which one.';
      } else if (spl.err === 'empty') {
        msg = 'Nothing to splice: empty selection.';
      } else {
        msg = 'Splice failed (' + spl.err + ').';
      }
      setApplyStatus(msg, 'error');
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }

    // 4) Write the spliced source back, React-safe, and fight controlled
    //    reverts that drop paragraph breaks. Record a trace of every retry
    //    so the popup status reflects what actually happened.
    const persistTrace = [];
    let persist;
    try {
      persist = await persistTextareaValue(ta, spl.value, (entry) => persistTrace.push(entry));
    } catch (err) {
      setApplyStatus(
        'Could not write into the edit panel: ' + (err && err.message ? err.message : String(err)),
        'error'
      );
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }
    state.applyEditBtn = editBtn;
    state.applyTextarea = ta;
    scrollToActiveEditPanel();
    setApplySplicePreview(spl.value);
    refreshReviewDiscardVisible();
    if (!persist.ok) {
      const retries = persistTrace.filter((entry) => entry.step === 'retry').length;
      const lastRetry = persistTrace.filter((entry) => entry.step === 'retry').pop();
      const lastLen = lastRetry ? lastRetry.afterLength : persistTrace[0].valueLength;
      const lastNL = lastRetry ? lastRetry.gotNewlines : persistTrace[0].gotNewlines;
      const sync = persist.synchronizedReact ? 'react-synced' : 'no-react-handler';
      const summary = retries === 0
        ? 'No writes attempted'
        : 'After ' + retries + ' retries: ' + lastLen + ' chars, ' + lastNL + '/' + wantFromTrace(persistTrace) + ' newlines (' + sync + ')';
      setApplyStatus(
        'JanitorAI reverted the edit. ' + summary +
          ' — copy result and paste into the edit box, then Save.',
        'error'
      );
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }

    if (state.config.autoApply) {
      // Auto-apply: also wait for and click Save. The spliced-in-place
      // textarea is still cancellable from the chat UI; this just adds
      // the Save click.
      setApplyStatus('Saving\u2026', 'loading');
      const saveRoot = ta.closest(SELECTORS.messageWrapper) || messageEl || document;
      let save = await waitForElement(SELECTORS.confirmButton, 5000, {
        root: saveRoot,
        rejectExisting: preexistingSaves,
      });
      if (!save) {
        save = await waitForElement(SELECTORS.confirmButton, 5000, {
          root: document,
          rejectExisting: preexistingSaves,
        });
      }
      if (!save) {
        setApplyStatus('Save button didn\'t appear within 5 seconds. The splice is in place \u2014 click Save in chat to apply, or Esc to discard.', 'error');
        state.applyBusy = false;
        refreshApplyEnabled();
        return;
      }
      try {
        save.click();
      } catch (err) {
        setApplyStatus('Splice in place, but Save click failed: ' + (err && err.message ? err.message : String(err)) + '. Click Save in chat manually.', 'error');
        state.applyBusy = false;
        refreshApplyEnabled();
        return;
      }
      state.applyEditBtn = null;
      state.applyTextarea = null;
      setApplyStatus('Applied.', 'ok');
      hidePopup();
      state.applyBusy = false;
      refreshApplyEnabled();
      return;
    }

    // Manual-review: stop here. The user reviews the spliced textarea in
    // place and clicks Save (or Cancel to discard). The popup shows the
    // spliced preview so they can see what was substituted.
    setApplyStatus(
      'Spliced with ' + persist.gotNewlines + ' line breaks (re-synced ' + (persist.synchronizedReact ? 'yes' : 'no') + ') — review in the chat edit panel, then Save.',
      'ok'
    );
    state.applyBusy = false;
    refreshApplyEnabled();
  };

  // ---------------------------------------------------------------------
  // Popup
  // ---------------------------------------------------------------------

  const ensurePopup = () => {
    if (state.popupEl && document.body.contains(state.popupEl)) return state.popupEl;
    state.popupEl = buildPopup();
    document.body.appendChild(state.popupEl);
    wirePopup(state.popupEl);
    renderProfileButtons();
    state.hasStoredPopupPosition = restorePopupPosition(state.popupEl);
    state.popupSize = restorePopupSize(state.popupEl);
    syncProfileButtons();
    syncLengthControls();
    refreshRewriteEnabled();
    refreshApplyEnabled();
    refreshReviewDiscardVisible();
    return state.popupEl;
  };

  const buildPopup = () => {
    const popup = document.createElement('div');
    popup.id = POPUP_ID;
    popup.dataset.visible = 'false';
    popup.setAttribute('role', 'dialog');
    popup.setAttribute('aria-label', 'JanitorAI Rewrite Assistant');
    popup.innerHTML = `
      <div class="${SCRIPT_ID}-header" data-handle>
        <span class="${SCRIPT_ID}-title">Rewrite Assistant</span>
        <button class="${SCRIPT_ID}-settings-cog" type="button" aria-label="Settings" title="Settings">⚙</button>
        <button class="${SCRIPT_ID}-close" type="button" aria-label="Close" title="Close">×</button>
      </div>
      <div class="${SCRIPT_ID}-body">
        <div class="${SCRIPT_ID}-section-label">Selection</div>
        <textarea class="${SCRIPT_ID}-selection-preview"
                  readonly
                  aria-label="Selected text"
                  aria-live="polite"
                  data-empty="true"
                  placeholder="Highlighted message text appears here."></textarea>

        <div class="${SCRIPT_ID}-section-heading">
          <div class="${SCRIPT_ID}-section-label">Style</div>
          <button class="${SCRIPT_ID}-profiles-reset" type="button"
                  title="Restore and re-add the 13 built-in profiles; custom profiles are kept.">Reset to defaults</button>
        </div>
        <div class="${SCRIPT_ID}-profiles" role="radiogroup" aria-label="Rewrite style">
        </div>
        <div class="${SCRIPT_ID}-profile-actions">
          <button class="${SCRIPT_ID}-custom-prompt" type="button"
                  title="Write a one-off instruction, optionally refine it, then Run or Save as profile.">Custom prompt</button>
          <button class="${SCRIPT_ID}-new-profile" type="button"
                  title="Create a permanent style profile.">+ New profile</button>
        </div>

        <div class="${SCRIPT_ID}-length-row">
          <label class="${SCRIPT_ID}-length-toggle">
            <input type="checkbox" class="${SCRIPT_ID}-length-enabled">
            <span class="${SCRIPT_ID}-length-switch" aria-hidden="true"></span>
            <span class="${SCRIPT_ID}-length-toggle-label">Length</span>
          </label>
          <input type="range"
                 class="${SCRIPT_ID}-length-slider"
                 min="-99" max="200" step="1"
                 aria-label="Length percent adjustment">
          <button type="button"
                  class="${SCRIPT_ID}-length-value"
                  data-mode="display"
                  title="Click to type an exact percentage (-99 to 1000)"
                  aria-label="Length percentage. Click to type.">+0%</button>
        </div>

        <button class="${SCRIPT_ID}-rewrite" type="button" disabled>Rewrite</button>
        <div class="${SCRIPT_ID}-status" data-state="idle" aria-live="polite"></div>

        <div class="${SCRIPT_ID}-section-label">Result</div>
        <textarea class="${SCRIPT_ID}-result"
                  readonly
                  aria-label="Rewrite result"
                  data-empty="true"
                  placeholder="Rewrite output will appear here."></textarea>
        <div class="${SCRIPT_ID}-result-actions">
          <button class="${SCRIPT_ID}-copy" type="button" disabled>Copy result</button>
          <button class="${SCRIPT_ID}-apply" type="button" disabled
                  title="Open the message's edit panel with this rewrite spliced in. Manual-review by default — click Save in chat to apply.">Apply to message</button>
        </div>

        <div class="${SCRIPT_ID}-apply-review-wrap" data-visible="false" style="display:none">
          <div class="${SCRIPT_ID}-apply-preview-label">Spliced message (in chat edit panel)</div>
          <textarea class="${SCRIPT_ID}-apply-splice"
                    readonly
                    aria-label="Spliced message preview"
                    data-empty="true"></textarea>
          <div class="${SCRIPT_ID}-apply-actions">
            <button class="${SCRIPT_ID}-apply-discard" type="button"
                    title="Dismiss the open chat-side edit panel and discard the splice.">Discard splice</button>
          </div>
        </div>
        <div class="${SCRIPT_ID}-apply-status" data-state="idle" aria-live="polite"></div>

        <div class="${SCRIPT_ID}-hint"></div>
      </div>
      <button class="${SCRIPT_ID}-resize-handle" type="button"
              aria-label="Resize Rewrite Assistant panel"
              title="Drag to resize. Arrow keys resize in 16px steps."></button>
    `;
    return popup;
  };

  const wirePopup = (popup) => {
    popup.querySelector(`.${SCRIPT_ID}-close`).addEventListener('click', hidePopup);
    popup.querySelector(`.${SCRIPT_ID}-settings-cog`).addEventListener('click', showSettingsModal);
    popup.querySelector(`.${SCRIPT_ID}-rewrite`).addEventListener('click', onRewrite);
    popup.querySelector(`.${SCRIPT_ID}-copy`).addEventListener('click', onCopy);
    popup.querySelector(`.${SCRIPT_ID}-apply`).addEventListener('click', onApply);
    popup.querySelector(`.${SCRIPT_ID}-apply-discard`).addEventListener('click', onDiscardSplice);
    popup.querySelector(`.${SCRIPT_ID}-profiles-reset`).addEventListener('click', resetBuiltInProfiles);
    popup.querySelector(`.${SCRIPT_ID}-custom-prompt`).addEventListener('click', showCustomPromptModal);
    popup.querySelector(`.${SCRIPT_ID}-new-profile`).addEventListener('click', () => showProfileEditor(null));
    popup.querySelector(`.${SCRIPT_ID}-profiles`).addEventListener('click', (event) => {
      const button = event.target.closest(`.${SCRIPT_ID}-profile-btn`);
      if (button) setProfile(button.dataset.profile);
    });
    popup.querySelector(`.${SCRIPT_ID}-profiles`).addEventListener('contextmenu', (event) => {
      const button = event.target.closest(`.${SCRIPT_ID}-profile-btn`);
      if (!button) return;
      event.preventDefault();
      const profile = state.profiles.find((entry) => entry.id === button.dataset.profile);
      if (profile) showProfileEditor(profile);
    });

    // Length controls
    const toggle = popup.querySelector(`.${SCRIPT_ID}-length-enabled`);
    const slider = popup.querySelector(`.${SCRIPT_ID}-length-slider`);
    const valueLabel = popup.querySelector(`.${SCRIPT_ID}-length-value`);

    toggle.addEventListener('change', () => {
      state.config.lengthEnabled = !!toggle.checked;
      saveConfig(state.config);
      syncLengthControls();
    });

    slider.addEventListener('input', () => {
      const v = parseInt(slider.value, 10);
      state.config.lengthPct = v;
      valueLabel.textContent = formatPct(v);
      // Persist on each input — slider moves are infrequent enough.
      saveConfig(state.config);
    });

    valueLabel.addEventListener('click', onLengthValueClick);

    makeDraggable(popup, popup.querySelector('[data-handle]'));
    makeResizable(popup, popup.querySelector(`.${SCRIPT_ID}-resize-handle`));
    wireSelectionResize(popup.querySelector(`.${SCRIPT_ID}-selection-preview`));
    restoreSelectionSize(popup.querySelector(`.${SCRIPT_ID}-selection-preview`));
  };

  // Click-to-edit handler for the length percentage label. Extracted so it
  // can be re-bound to a freshly created <button> after the input→button
  // swap without relying on arguments.callee (which is illegal under
  // 'use strict').
  const onLengthValueClick = (e) => {
    if (!state.config.lengthEnabled) return;
    const valueLabel = e.currentTarget;
    const slider = state.popupEl && state.popupEl.querySelector(`.${SCRIPT_ID}-length-slider`);
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.min = '-99';
    inp.max = '1000';
    inp.step = '1';
    inp.value = String(state.config.lengthPct || 0);
    inp.className = `${SCRIPT_ID}-length-value-input`;
    valueLabel.replaceWith(inp);
    inp.focus();
    inp.select();
    let closed = false;
    const restore = (apply) => {
      if (closed) return;
      closed = true;
      if (apply) {
        let v = parseInt(inp.value, 10);
        if (!Number.isFinite(v)) v = 0;
        v = Math.max(-99, Math.min(1000, Math.round(v)));
        state.config.lengthPct = v;
        if (slider && v > parseInt(slider.max, 10)) slider.max = String(v);
        if (slider) slider.value = String(v);
        saveConfig(state.config);
      }
      const fresh = document.createElement('button');
      fresh.type = 'button';
      fresh.className = `${SCRIPT_ID}-length-value`;
      fresh.dataset.mode = 'display';
      fresh.title = 'Click to type an exact percentage (-99 to 1000)';
      fresh.setAttribute('aria-label', 'Length percentage. Click to type.');
      fresh.textContent = formatPct(state.config.lengthPct || 0);
      fresh.addEventListener('click', onLengthValueClick);
      inp.replaceWith(fresh);
    };
    inp.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); restore(true); }
      else if (ev.key === 'Escape') { ev.preventDefault(); restore(false); }
    });
    inp.addEventListener('blur', () => restore(true));
  };

  const syncProfileButtons = () => {
    if (!state.popupEl) return;
    state.popupEl.querySelectorAll(`.${SCRIPT_ID}-profile-btn`).forEach((btn) => {
      const active = btn.dataset.profile === state.currentProfileId;
      btn.dataset.active = active ? 'true' : 'false';
      btn.setAttribute('aria-checked', active ? 'true' : 'false');
    });
  };

  const syncLengthControls = () => {
    if (!state.popupEl) return;
    const toggle = state.popupEl.querySelector(`.${SCRIPT_ID}-length-enabled`);
    const slider = state.popupEl.querySelector(`.${SCRIPT_ID}-length-slider`);
    const valueLabel = state.popupEl.querySelector(`.${SCRIPT_ID}-length-value`);
    toggle.checked = !!state.config.lengthEnabled;
    slider.disabled = !state.config.lengthEnabled;
    const v = state.config.lengthPct || 0;
    if (v > parseInt(slider.max, 10)) slider.max = String(v);
    slider.value = String(v);
    valueLabel.textContent = formatPct(v);
  };

  const refreshRewriteEnabled = () => {
    if (!state.popupEl) return;
    const rewrite = state.popupEl.querySelector(`.${SCRIPT_ID}-rewrite`);
    const hint = state.popupEl.querySelector(`.${SCRIPT_ID}-hint`);
    const enabled = !state.isLoading && configIsComplete() && !!state.selection;
    rewrite.disabled = !enabled;
    if (!configIsComplete()) {
      hint.textContent = incompleteConfigMessage();
    } else {
      hint.textContent = '';
    }
  };

  const showPopup = (selection, selectionChanged = true) => {
    const popup = ensurePopup();
    const rect = selection.range.getBoundingClientRect();

    // A new selection invalidates in-flight rewrites and any pending
    // Apply review state so a stale result cannot be applied to the
    // wrong message/span. Leave the chat-side edit panel alone — the
    // user may still want to Save/Cancel it manually.
    if (selectionChanged) {
      bumpRewriteGeneration();
      if (state.ledger) {
        state.ledger.slices.forEach((sl) => {
          if (sl.status === 'running') sl.status = 'pending';
        });
        try { saveLedger(state.ledger.key, state.ledger); } catch (_) { /* ignore */ }
        state.ledger = null;
      }
      if (state.ledgerEl) hideLedgerView();
      setResult('');
      setApplySplicePreview('');
      setApplyStatus('', 'idle');
      setStatus('', 'idle');
      setLoading(false);
    }

    popup.querySelector(`.${SCRIPT_ID}-selection-preview`).value = selection.text;
    popup.querySelector(`.${SCRIPT_ID}-selection-preview`).dataset.empty = selection.text ? 'false' : 'true';
    popup.style.visibility = 'hidden';
    popup.style.display = 'flex';
    popup.dataset.visible = 'true';
    if (state.hasStoredPopupPosition) {
      fitPopupToUsableViewport(popup);
    } else {
      positionPopup(popup, rect);
    }
    popup.style.visibility = '';
    refreshRewriteEnabled();
    refreshApplyEnabled();
    refreshReviewDiscardVisible();
  };

  const hidePopup = () => {
    if (!state.popupEl) return;
    state.popupEl.dataset.visible = 'false';
    state.popupEl.style.display = 'none';
  };

  const getComposerOverlayRect = () => {
    const candidates = Array.from(document.querySelectorAll(SELECTORS.chatComposer));
    const textarea = document.querySelector(SELECTORS.chatComposerTextarea);
    if (textarea) {
      let ancestor = textarea;
      while (ancestor && ancestor !== document.body) {
        const position = getComputedStyle(ancestor).position;
        if (position === 'fixed' || position === 'sticky') {
          candidates.push(ancestor);
          break;
        }
        ancestor = ancestor.parentElement;
      }
    }

    for (const element of candidates) {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const overlaysBottom =
        (style.position === 'fixed' || style.position === 'sticky') &&
        rect.height > 0 &&
        rect.width > 0 &&
        rect.top < window.innerHeight &&
        rect.bottom >= window.innerHeight - 2;
      if (overlaysBottom) return rect;
    }
    return null;
  };

  const horizontalRangesOverlap = (left, width, rect) =>
    left < rect.right && left + width > rect.left;

  const usableBottomFor = (left, width, margin = 0) => {
    const composerRect = getComposerOverlayRect();
    if (composerRect && horizontalRangesOverlap(left, width, composerRect)) {
      return Math.max(margin, composerRect.top - margin);
    }
    return window.innerHeight - margin;
  };

  const clampPopupCoordinates = (popup, proposedLeft, proposedTop, margin = 0) => {
    const width = popup.offsetWidth;
    const height = popup.offsetHeight;
    const left = Math.max(margin, Math.min(proposedLeft, window.innerWidth - width - margin));
    const usableBottom = usableBottomFor(left, width, margin);
    const maxTop = Math.max(margin, usableBottom - height);
    const top = Math.max(margin, Math.min(proposedTop, maxTop));
    return { left, top, usableBottom };
  };

  const fitPopupToUsableViewport = (popup) => {
    const margin = POPUP_VIEWPORT_MARGIN;
    const proposedLeft = parseFloat(popup.style.left) || margin;
    const viewportMaxWidth = Math.max(1, window.innerWidth - margin * 2);
    const minWidth = Math.min(POPUP_MIN_WIDTH, viewportMaxWidth);
    const preferredWidth = state.popupSize ? state.popupSize.width : POPUP_DEFAULT_WIDTH;
    const width = Math.max(minWidth, Math.min(preferredWidth, viewportMaxWidth));
    popup.style.minWidth = `${minWidth}px`;
    popup.style.width = `${width}px`;
    const left = Math.max(margin, Math.min(proposedLeft, window.innerWidth - width - margin));
    const usableBottom = usableBottomFor(left, width, margin);
    const maxHeight = Math.max(1, usableBottom - margin);
    const minHeight = Math.min(POPUP_MIN_HEIGHT, maxHeight);
    popup.style.minHeight = `${minHeight}px`;
    popup.style.maxHeight = `${maxHeight}px`;
    if (state.popupSize) {
      popup.style.height = `${Math.max(minHeight, Math.min(state.popupSize.height, maxHeight))}px`;
      popup.dataset.resized = 'true';
    } else {
      popup.style.height = '';
      popup.dataset.resized = 'false';
    }
    const proposedTop = parseFloat(popup.style.top) || margin;
    const position = clampPopupCoordinates(popup, left, proposedTop, margin);
    popup.style.left = `${position.left}px`;
    popup.style.top = `${position.top}px`;
    popup.style.right = 'auto';
    popup.style.bottom = 'auto';
  };

  const positionPopup = (popup, anchorRect) => {
    const margin = POPUP_VIEWPORT_MARGIN;
    const viewportMaxWidth = Math.max(1, window.innerWidth - margin * 2);
    const minWidth = Math.min(POPUP_MIN_WIDTH, viewportMaxWidth);
    const preferredWidth = state.popupSize ? state.popupSize.width : POPUP_DEFAULT_WIDTH;
    const width = Math.max(minWidth, Math.min(preferredWidth, viewportMaxWidth));
    popup.style.minWidth = `${minWidth}px`;
    popup.style.width = `${width}px`;
    let left = anchorRect.left + anchorRect.width / 2 - width / 2;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    const usableBottom = usableBottomFor(left, width, margin);
    const maxHeight = Math.max(1, usableBottom - margin);
    const minHeight = Math.min(POPUP_MIN_HEIGHT, maxHeight);
    popup.style.minHeight = `${minHeight}px`;
    popup.style.maxHeight = `${maxHeight}px`;
    if (state.popupSize) {
      popup.style.height = `${Math.max(minHeight, Math.min(state.popupSize.height, maxHeight))}px`;
      popup.dataset.resized = 'true';
    } else {
      popup.style.height = '';
      popup.dataset.resized = 'false';
    }

    const height = popup.offsetHeight;
    const below = anchorRect.bottom + margin;
    const above = anchorRect.top - height - margin;
    const preferredTop = below + height <= usableBottom ? below : above;
    const position = clampPopupCoordinates(popup, left, preferredTop, margin);
    popup.style.left = `${position.left}px`;
    popup.style.top = `${position.top}px`;
    popup.style.right = 'auto';
    popup.style.bottom = 'auto';
  };

  // Drag-to-move (adapted from Greasy Fork #551458, MIT).
  const makeDraggable = (container, handle) => {
    let isDragging = false;
    let wasDragged = false;
    let startX = 0, startY = 0, initialLeft = 0, initialTop = 0;
    const onStart = (e) => {
      isDragging = true;
      wasDragged = false;
      startX = e.clientX;
      startY = e.clientY;
      const rect = container.getBoundingClientRect();
      initialLeft = rect.left;
      initialTop = rect.top;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onEnd);
      e.preventDefault();
    };
    const onMove = (e) => {
      if (!isDragging) return;
      wasDragged = true;
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      const position = clampPopupCoordinates(container, initialLeft + dx, initialTop + dy);
      container.style.left = `${position.left}px`;
      container.style.top = `${position.top}px`;
      container.style.right = 'auto';
      container.style.bottom = 'auto';
      e.preventDefault();
    };
    const onEnd = () => {
      isDragging = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onEnd);
      if (wasDragged) {
        state.hasStoredPopupPosition = true;
        try {
          GM_setValue(POSITION_KEY, JSON.stringify({ left: container.style.left, top: container.style.top }));
        } catch (err) { log('failed to persist popup position:', err); }
      }
    };
    handle.addEventListener('mousedown', onStart);
    window.addEventListener('resize', debounce(() => {
      if (container.dataset.visible === 'true') fitPopupToUsableViewport(container);
    }, 100));
  };

  const restorePopupPosition = (popup) => {
    try {
      const raw = GM_getValue(POSITION_KEY, null);
      if (!raw) return false;
      const { left, top } = JSON.parse(raw);
      if (typeof left !== 'string' || typeof top !== 'string') return false;
      popup.style.left = left;
      popup.style.top = top;
      popup.style.right = 'auto';
      popup.style.bottom = 'auto';
      return true;
    } catch (err) {
      log('failed to restore popup position:', err);
      return false;
    }
  };

  const restorePopupSize = (popup) => {
    try {
      const raw = GM_getValue(SIZE_KEY, null);
      if (!raw) return null;
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const width = parseFloat(parsed && parsed.width);
      const height = parseFloat(parsed && parsed.height);
      if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
        return null;
      }
      popup.style.width = `${width}px`;
      popup.style.height = `${height}px`;
      popup.dataset.resized = 'true';
      return { width, height };
    } catch (err) {
      log('failed to restore popup size:', err);
      return null;
    }
  };

  const persistPopupSize = (popup) => {
    const size = { width: popup.offsetWidth, height: popup.offsetHeight };
    state.popupSize = size;
    try {
      GM_setValue(SIZE_KEY, JSON.stringify({
        width: `${size.width}px`,
        height: `${size.height}px`,
      }));
    } catch (err) { log('failed to persist popup size:', err); }
  };

  const resizePopupTo = (popup, proposedWidth, proposedHeight) => {
    const rect = popup.getBoundingClientRect();
    const maxWidth = Math.max(1, window.innerWidth - rect.left);
    const minWidth = Math.min(POPUP_MIN_WIDTH, maxWidth);
    const width = Math.max(minWidth, Math.min(proposedWidth, maxWidth));
    const usableBottom = usableBottomFor(rect.left, width);
    const maxHeight = Math.max(1, usableBottom - rect.top);
    const minHeight = Math.min(POPUP_MIN_HEIGHT, maxHeight);
    const height = Math.max(minHeight, Math.min(proposedHeight, maxHeight));

    popup.style.minWidth = `${minWidth}px`;
    popup.style.minHeight = `${minHeight}px`;
    popup.style.maxHeight = `${maxHeight}px`;
    popup.style.width = `${width}px`;
    popup.style.height = `${height}px`;
    popup.dataset.resized = 'true';
  };

  const makeResizable = (popup, handle) => {
    let resizing = false;
    let startX = 0;
    let startY = 0;
    let startWidth = 0;
    let startHeight = 0;

    const onMove = (event) => {
      if (!resizing) return;
      resizePopupTo(
        popup,
        startWidth + event.clientX - startX,
        startHeight + event.clientY - startY,
      );
      event.preventDefault();
    };

    const onEnd = () => {
      if (!resizing) return;
      resizing = false;
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onEnd);
      persistPopupSize(popup);
    };

    handle.addEventListener('mousedown', (event) => {
      resizing = true;
      startX = event.clientX;
      startY = event.clientY;
      startWidth = popup.offsetWidth;
      startHeight = popup.offsetHeight;
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onEnd);
      event.preventDefault();
      event.stopPropagation();
    });

    handle.addEventListener('keydown', (event) => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      const step = event.shiftKey ? 32 : 16;
      const widthDelta = event.key === 'ArrowRight' ? step : event.key === 'ArrowLeft' ? -step : 0;
      const heightDelta = event.key === 'ArrowDown' ? step : event.key === 'ArrowUp' ? -step : 0;
      resizePopupTo(popup, popup.offsetWidth + widthDelta, popup.offsetHeight + heightDelta);
      persistPopupSize(popup);
      event.preventDefault();
    });
  };

  // ---------------------------------------------------------------------
  // Ledger view
  // ---------------------------------------------------------------------

  const ensureLedgerView = () => {
    if (state.ledgerEl && document.body.contains(state.ledgerEl)) return state.ledgerEl;
    state.ledgerEl = buildLedgerView();
    document.body.appendChild(state.ledgerEl);
    wireLedgerView(state.ledgerEl);
    return state.ledgerEl;
  };

  const buildLedgerView = () => {
    const el = document.createElement('div');
    el.id = LEDGER_ID;
    el.dataset.visible = 'false';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-label', 'Ledger rewrite progress');
    el.innerHTML = `
      <div class="${SCRIPT_ID}-ledger-header" data-handle>
        <span class="${SCRIPT_ID}-ledger-title">Ledger rewrite</span>
        <button class="${SCRIPT_ID}-ledger-cancel" type="button" aria-label="Cancel ledger" title="Cancel and save progress">×</button>
      </div>
      <div class="${SCRIPT_ID}-ledger-body">
        <div class="${SCRIPT_ID}-ledger-status" data-state="running" aria-live="polite"></div>
        <div class="${SCRIPT_ID}-ledger-list" role="list"></div>
        <div class="${SCRIPT_ID}-ledger-hint">
          Each slice is rewritten separately. The result is assembled when all slices are done or skipped.
          Ledger state is saved — close and resume by clicking Rewrite again on the same selection.
        </div>
      </div>
    `;
    return el;
  };

  const wireLedgerView = (el) => {
    el.querySelector(`.${SCRIPT_ID}-ledger-cancel`).addEventListener('click', onLedgerCancel);
  };

  const showLedgerView = () => {
    const el = ensureLedgerView();
    const rect = state.selection && state.selection.range
      ? state.selection.range.getBoundingClientRect()
      : { left: window.innerWidth / 2 - 200, right: window.innerWidth / 2 + 200, top: 100, bottom: 100, width: 400 };
    positionLedgerView(el, rect);
    el.dataset.visible = 'true';
    el.style.display = 'flex';
  };

  const hideLedgerView = () => {
    if (!state.ledgerEl) return;
    state.ledgerEl.dataset.visible = 'false';
    state.ledgerEl.style.display = 'none';
  };

  const positionLedgerView = (el, anchorRect) => {
    const LEDGER_W = 420;
    const LEDGER_ESTIMATED_H = 400;
    const margin = 8;
    let left = anchorRect.left + (anchorRect.width || 0) / 2 - LEDGER_W / 2;
    let top = anchorRect.bottom + margin;
    if (top + LEDGER_ESTIMATED_H > window.innerHeight) {
      top = Math.max(margin, anchorRect.top - LEDGER_ESTIMATED_H - margin);
    }
    left = Math.max(margin, Math.min(left, window.innerWidth - LEDGER_W - margin));
    top = Math.max(margin, top);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
    el.style.right = 'auto';
    el.style.bottom = 'auto';
  };

  const renderLedgerView = () => {
    if (!state.ledgerEl || !state.ledger) return;
    const listEl = state.ledgerEl.querySelector(`.${SCRIPT_ID}-ledger-list`);
    const statusEl = state.ledgerEl.querySelector(`.${SCRIPT_ID}-ledger-status`);
    const total = state.ledger.slices.length;
    let done = 0, pending = 0, running = 0, error = 0, skipped = 0;
    state.ledger.slices.forEach((s) => {
      if (s.status === 'done') done++;
      else if (s.status === 'pending') pending++;
      else if (s.status === 'running') running++;
      else if (s.status === 'error') error++;
      else if (s.status === 'skipped') skipped++;
    });
    const parts = [`${done}/${total} done`];
    if (running) parts.push(`${running} running`);
    if (pending) parts.push(`${pending} pending`);
    if (skipped) parts.push(`${skipped} skipped`);
    if (error) parts.push(`${error} error`);
    statusEl.textContent = parts.join(' · ');
    statusEl.dataset.state = error > 0 ? 'error' : (running > 0 ? 'running' : 'idle');

    listEl.innerHTML = '';
    state.ledger.slices.forEach((sl, i) => {
      const row = document.createElement('div');
      row.className = `${SCRIPT_ID}-ledger-row`;
      row.dataset.status = sl.status;
      row.setAttribute('role', 'listitem');

      const hdr = document.createElement('div');
      hdr.className = `${SCRIPT_ID}-ledger-row-header`;

      const badge = document.createElement('span');
      badge.className = `${SCRIPT_ID}-ledger-row-badge`;
      const labels = { pending: 'pending', running: 'rewriting…', done: '✓ done', skipped: 'skipped', error: '✗ error' };
      badge.textContent = `Slice ${i + 1}/${total} · ${labels[sl.status] || sl.status}`;
      hdr.appendChild(badge);

      const acts = document.createElement('div');
      acts.className = `${SCRIPT_ID}-ledger-row-actions`;

      const retry = document.createElement('button');
      retry.type = 'button';
      retry.className = `${SCRIPT_ID}-ledger-row-retry`;
      retry.textContent = 'Retry';
      retry.disabled = sl.status === 'running';
      retry.addEventListener('click', () => onSliceRetry(i));
      acts.appendChild(retry);

      const skip = document.createElement('button');
      skip.type = 'button';
      skip.className = `${SCRIPT_ID}-ledger-row-skip`;
      skip.textContent = sl.status === 'skipped' ? 'Unskip' : 'Skip';
      skip.disabled = sl.status === 'running';
      skip.addEventListener('click', () => onSliceSkip(i));
      acts.appendChild(skip);

      hdr.appendChild(acts);
      row.appendChild(hdr);

      const preview = document.createElement('div');
      preview.className = `${SCRIPT_ID}-ledger-row-preview`;
      preview.textContent = sl.result != null ? sl.result : sl.text;
      row.appendChild(preview);

      listEl.appendChild(row);
    });
  };

  // ---------------------------------------------------------------------
  // Settings modal
  // ---------------------------------------------------------------------

  const ensureSettingsModal = () => {
    if (state.modalEl && document.body.contains(state.modalEl)) return state.modalEl;
    state.modalEl = buildSettingsModal();
    document.body.appendChild(state.modalEl);
    wireSettingsModal(state.modalEl);
    return state.modalEl;
  };

  const buildSettingsModal = () => {
    const modal = document.createElement('div');
    modal.id = MODAL_ID;
    modal.dataset.visible = 'false';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Rewrite Assistant settings');
    modal.innerHTML = `
      <div class="${SCRIPT_ID}-settings-backdrop" data-action="close"></div>
      <div class="${SCRIPT_ID}-settings-panel">
        <div class="${SCRIPT_ID}-settings-header">
          <span class="${SCRIPT_ID}-settings-title">Rewrite Assistant — Settings</span>
          <button class="${SCRIPT_ID}-settings-close" type="button" aria-label="Close" data-action="close">×</button>
        </div>
        <div class="${SCRIPT_ID}-settings-body">
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">Provider</span>
            <select class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-provider">
              <option value="${PROVIDER_OPENAI}">OpenAI-compatible</option>
              <option value="${PROVIDER_ANTHROPIC}">Anthropic (Messages API)</option>
            </select>
          </label>
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">API URL <span class="${SCRIPT_ID}-settings-hint ${SCRIPT_ID}-settings-url-hint"></span></span>
            <input type="text" class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-apiurl" placeholder="">
          </label>
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">Model name</span>
            <input type="text" class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-apimodel" placeholder="">
          </label>
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">API key <span class="${SCRIPT_ID}-settings-hint ${SCRIPT_ID}-settings-key-hint"></span></span>
            <input type="password" class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-apikey" placeholder="">
          </label>
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">Temperature <span class="${SCRIPT_ID}-settings-hint">(0–2; default 0.7)</span></span>
            <input type="number" class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-temp" min="0" max="2" step="0.1" value="0.7">
          </label>
          <label class="${SCRIPT_ID}-settings-row ${SCRIPT_ID}-settings-maxtokens-row">
            <span class="${SCRIPT_ID}-settings-label">Max output tokens <span class="${SCRIPT_ID}-settings-hint">(required for Anthropic; raise if rewrites truncate)</span></span>
            <input type="number" class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-maxtokens" min="256" max="128000" step="1" value="4096">
          </label>
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">Model context size <span class="${SCRIPT_ID}-settings-hint">(tokens; selections over ~1/6 of this are windowed into slices — Ledger Pattern — instead of truncated)</span></span>
            <input type="number" class="${SCRIPT_ID}-input ${SCRIPT_ID}-input-ctx" min="1024" max="1000000" step="1" value="8192">
          </label>
          <label class="${SCRIPT_ID}-settings-row ${SCRIPT_ID}-settings-check-row">
            <span class="${SCRIPT_ID}-settings-check">
              <input type="checkbox" class="${SCRIPT_ID}-input-autoapply">
              <span class="${SCRIPT_ID}-settings-label">Auto-apply <span class="${SCRIPT_ID}-settings-hint">(after splice, click Save for you — still defaults off; manual review recommended)</span></span>
            </span>
          </label>
        </div>
        <div class="${SCRIPT_ID}-settings-foot">
          <button class="${SCRIPT_ID}-settings-save" type="button">Save</button>
          <button class="${SCRIPT_ID}-settings-cancel" type="button" data-action="close">Cancel</button>
        </div>
      </div>
    `;
    return modal;
  };

  const syncSettingsProviderUi = (modal) => {
    if (!modal) return;
    const provider = normalizeProvider(
      modal.querySelector(`.${SCRIPT_ID}-input-provider`).value
    );
    const meta = getProviderMeta(provider);
    const urlInput = modal.querySelector(`.${SCRIPT_ID}-input-apiurl`);
    const modelInput = modal.querySelector(`.${SCRIPT_ID}-input-apimodel`);
    const keyInput = modal.querySelector(`.${SCRIPT_ID}-input-apikey`);
    const urlHint = modal.querySelector(`.${SCRIPT_ID}-settings-url-hint`);
    const keyHint = modal.querySelector(`.${SCRIPT_ID}-settings-key-hint`);
    const maxRow = modal.querySelector(`.${SCRIPT_ID}-settings-maxtokens-row`);
    if (urlHint) urlHint.textContent = '(' + meta.urlHint + ')';
    if (keyHint) keyHint.textContent = '(' + meta.keyHint + ')';
    if (urlInput) urlInput.placeholder = meta.urlPlaceholder;
    if (modelInput) modelInput.placeholder = meta.modelPlaceholder;
    if (keyInput) keyInput.placeholder = meta.keyRequired ? '(required)' : '(optional)';
    if (maxRow) maxRow.style.display = meta.showMaxTokens ? '' : 'none';
  };

  const wireSettingsModal = (modal) => {
    modal.querySelectorAll('[data-action="close"]').forEach((el) => {
      el.addEventListener('click', hideSettingsModal);
    });
    modal.querySelector(`.${SCRIPT_ID}-settings-save`).addEventListener('click', saveSettingsFromModal);
    modal.querySelector(`.${SCRIPT_ID}-input-provider`).addEventListener('change', () => {
      syncSettingsProviderUi(modal);
    });
  };

  const showSettingsModal = () => {
    const modal = ensureSettingsModal();
    const provider = normalizeProvider(state.config.apiProvider);
    modal.querySelector(`.${SCRIPT_ID}-input-provider`).value = provider;
    modal.querySelector(`.${SCRIPT_ID}-input-apiurl`).value = state.config.apiUrl || '';
    modal.querySelector(`.${SCRIPT_ID}-input-apimodel`).value = state.config.apiModel || '';
    modal.querySelector(`.${SCRIPT_ID}-input-apikey`).value = state.config.apiKey || '';
    const tempInput = modal.querySelector(`.${SCRIPT_ID}-input-temp`);
    tempInput.value = String(typeof state.config.directTemp === 'number' ? state.config.directTemp : 0.7);
    const maxInput = modal.querySelector(`.${SCRIPT_ID}-input-maxtokens`);
    maxInput.value = String(clampMaxOutputTokens(state.config.maxOutputTokens));
    const ctxInput = modal.querySelector(`.${SCRIPT_ID}-input-ctx`);
    ctxInput.value = String(state.config.ctxTokens || 8192);
    modal.querySelector(`.${SCRIPT_ID}-input-autoapply`).checked = !!state.config.autoApply;
    syncSettingsProviderUi(modal);
    modal.dataset.visible = 'true';
    modal.style.display = 'flex';
    setTimeout(() => modal.querySelector(`.${SCRIPT_ID}-input-provider`).focus(), 0);
  };

  const hideSettingsModal = () => {
    if (!state.modalEl) return;
    state.modalEl.dataset.visible = 'false';
    state.modalEl.style.display = 'none';
  };

  const saveSettingsFromModal = () => {
    if (!state.modalEl) return;
    const apiProvider = normalizeProvider(
      state.modalEl.querySelector(`.${SCRIPT_ID}-input-provider`).value
    );
    const apiUrl = state.modalEl.querySelector(`.${SCRIPT_ID}-input-apiurl`).value.trim();
    const apiModel = state.modalEl.querySelector(`.${SCRIPT_ID}-input-apimodel`).value.trim();
    const apiKey = state.modalEl.querySelector(`.${SCRIPT_ID}-input-apikey`).value.trim();
    const tempRaw = state.modalEl.querySelector(`.${SCRIPT_ID}-input-temp`).value;
    let directTemp = parseFloat(tempRaw);
    if (!Number.isFinite(directTemp)) directTemp = 0.7;
    directTemp = Math.max(0, Math.min(2, directTemp));
    const maxRaw = state.modalEl.querySelector(`.${SCRIPT_ID}-input-maxtokens`).value;
    const maxOutputTokens = clampMaxOutputTokens(maxRaw);
    const ctxRaw = state.modalEl.querySelector(`.${SCRIPT_ID}-input-ctx`).value;
    let ctxTokens = parseInt(ctxRaw, 10);
    if (!Number.isFinite(ctxTokens)) ctxTokens = 8192;
    ctxTokens = Math.max(1024, Math.min(1000000, ctxTokens));
    const autoApply = !!state.modalEl.querySelector(`.${SCRIPT_ID}-input-autoapply`).checked;
    state.config = {
      ...state.config,
      apiProvider,
      apiUrl,
      apiModel,
      apiKey,
      directTemp,
      maxOutputTokens,
      ctxTokens,
      autoApply,
    };
    saveConfig(state.config);
    hideSettingsModal();
    refreshRewriteEnabled();
  };

  // ---------------------------------------------------------------------
  // Selection height persistence
  // ---------------------------------------------------------------------

  const restoreSelectionSize = (textarea) => {
    if (!textarea) return;
    try {
      const raw = GM_getValue(SELECTION_SIZE_KEY, null);
      if (!raw) {
        textarea.style.height = `${SELECTION_DEFAULT_HEIGHT}px`;
        return;
      }
      const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const height = parseFloat(parsed && parsed.height);
      if (!Number.isFinite(height) || height <= 0) {
        textarea.style.height = `${SELECTION_DEFAULT_HEIGHT}px`;
        return;
      }
      textarea.style.height = `${Math.max(SELECTION_MIN_HEIGHT, height)}px`;
    } catch (err) {
      log('failed to restore selection size:', err);
      textarea.style.height = `${SELECTION_DEFAULT_HEIGHT}px`;
    }
  };

  const persistSelectionSize = (textarea) => {
    if (!textarea) return;
    try {
      GM_setValue(SELECTION_SIZE_KEY, JSON.stringify({ height: `${textarea.offsetHeight}px` }));
    } catch (err) { log('failed to persist selection size:', err); }
  };

  const wireSelectionResize = (textarea) => {
    if (!textarea || textarea.dataset.resizeWired === 'true') return;
    textarea.dataset.resizeWired = 'true';
    let startHeight = 0;
    textarea.addEventListener('mousedown', () => {
      startHeight = textarea.offsetHeight;
    });
    document.addEventListener('mouseup', () => {
      if (!startHeight) return;
      if (textarea.offsetHeight !== startHeight) persistSelectionSize(textarea);
      startHeight = 0;
    });
    if (typeof ResizeObserver === 'function') {
      const observer = new ResizeObserver(debounce(() => {
        if (textarea.offsetParent === null) return;
        persistSelectionSize(textarea);
      }, 200));
      observer.observe(textarea);
    }
  };

  // ---------------------------------------------------------------------
  // Custom Prompt modal (Marinara showCustom)
  // ---------------------------------------------------------------------

  const ensureCustomModal = () => {
    if (state.customModalEl && document.body.contains(state.customModalEl)) return state.customModalEl;
    state.customModalEl = buildCustomModal();
    document.body.appendChild(state.customModalEl);
    wireCustomModal(state.customModalEl);
    return state.customModalEl;
  };

  const buildCustomModal = () => {
    const modal = document.createElement('div');
    modal.id = CUSTOM_MODAL_ID;
    modal.dataset.visible = 'false';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Custom Prompt');
    modal.innerHTML = `
      <div class="${SCRIPT_ID}-settings-backdrop" data-action="close"></div>
      <div class="${SCRIPT_ID}-settings-panel ${SCRIPT_ID}-custom-panel">
        <div class="${SCRIPT_ID}-settings-header">
          <span class="${SCRIPT_ID}-settings-title">Custom Prompt</span>
          <button class="${SCRIPT_ID}-settings-close" type="button" aria-label="Close" data-action="close">×</button>
        </div>
        <div class="${SCRIPT_ID}-settings-body">
          <p class="${SCRIPT_ID}-modal-info">Describe exactly what you want. Runs once and is saved for reuse.</p>
          <textarea class="${SCRIPT_ID}-input ${SCRIPT_ID}-custom-ta"
                    placeholder='e.g. "Make Sarah sound bubbly instead of angry, and 30% longer"'
                    aria-label="Custom rewrite instruction"></textarea>
          <div class="${SCRIPT_ID}-refine-row">
            <button class="${SCRIPT_ID}-custom-refine" type="button"
                    title='Refine a simple prompt into something more defined — e.g. "bigger, longer" → "Expand this text to be longer and more robust."'>Refine</button>
            <span class="${SCRIPT_ID}-custom-refine-status" aria-live="polite"></span>
          </div>
          <div class="${SCRIPT_ID}-customs-wrap" data-visible="false" style="display:none">
            <div class="${SCRIPT_ID}-settings-label">Past Prompts</div>
            <div class="${SCRIPT_ID}-customs-list"></div>
          </div>
        </div>
        <div class="${SCRIPT_ID}-settings-foot">
          <button class="${SCRIPT_ID}-custom-run" type="button">Run</button>
          <button class="${SCRIPT_ID}-custom-save-profile" type="button">Save as profile</button>
          <button class="${SCRIPT_ID}-settings-cancel" type="button" data-action="close">Cancel</button>
        </div>
      </div>
    `;
    return modal;
  };

  const wireCustomModal = (modal) => {
    modal.querySelectorAll('[data-action="close"]').forEach((el) => {
      el.addEventListener('click', hideCustomPromptModal);
    });
    modal.querySelector(`.${SCRIPT_ID}-custom-refine`).addEventListener('click', onCustomRefine);
    modal.querySelector(`.${SCRIPT_ID}-custom-run`).addEventListener('click', onCustomRun);
    modal.querySelector(`.${SCRIPT_ID}-custom-save-profile`).addEventListener('click', onCustomSaveAsProfile);
  };

  const renderCustomsList = (modal) => {
    const wrap = modal.querySelector(`.${SCRIPT_ID}-customs-wrap`);
    const list = modal.querySelector(`.${SCRIPT_ID}-customs-list`);
    list.replaceChildren();
    if (!state.customs.length) {
      wrap.dataset.visible = 'false';
      wrap.style.display = 'none';
      return;
    }
    wrap.dataset.visible = 'true';
    wrap.style.display = 'flex';
    state.customs.forEach((entry, index) => {
      const row = document.createElement('div');
      row.className = `${SCRIPT_ID}-customs-row`;
      const text = document.createElement('div');
      text.className = `${SCRIPT_ID}-customs-text`;
      text.textContent = entry;
      const useBtn = document.createElement('button');
      useBtn.type = 'button';
      useBtn.className = `${SCRIPT_ID}-customs-use`;
      useBtn.textContent = 'Use';
      useBtn.addEventListener('click', () => {
        modal.querySelector(`.${SCRIPT_ID}-custom-ta`).value = entry;
      });
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = `${SCRIPT_ID}-customs-delete`;
      delBtn.textContent = 'Delete';
      delBtn.addEventListener('click', () => {
        state.customs.splice(index, 1);
        saveCustoms();
        renderCustomsList(modal);
      });
      row.appendChild(text);
      row.appendChild(useBtn);
      row.appendChild(delBtn);
      list.appendChild(row);
    });
  };

  const showCustomPromptModal = () => {
    const modal = ensureCustomModal();
    modal.querySelector(`.${SCRIPT_ID}-custom-ta`).value = '';
    modal.querySelector(`.${SCRIPT_ID}-custom-refine-status`).textContent = '';
    renderCustomsList(modal);
    modal.dataset.visible = 'true';
    modal.style.display = 'flex';
    setTimeout(() => modal.querySelector(`.${SCRIPT_ID}-custom-ta`).focus(), 0);
  };

  const hideCustomPromptModal = () => {
    if (!state.customModalEl) return;
    state.customModalEl.dataset.visible = 'false';
    state.customModalEl.style.display = 'none';
  };

  const refineInstructionInPlace = async ({ textarea, statusEl, buttonEl }) => {
    const draft = textarea.value.trim();
    if (!draft) {
      statusEl.textContent = 'Type a rough prompt first.';
      return;
    }
    if (!configIsComplete()) {
      statusEl.textContent = incompleteConfigMessage();
      return;
    }
    buttonEl.disabled = true;
    buttonEl.textContent = 'Refining…';
    statusEl.textContent = '';
    try {
      const raw = await callInference(REFINE_SYS, 'Rough note: ' + draft);
      const out = stripWrapQuotes(String(raw || '').trim()).replace(/^["'“‘]+|["'”’]+$/g, '').trim();
      if (!out) {
        statusEl.textContent = 'Empty response.';
        return;
      }
      textarea.value = out;
      statusEl.textContent = 'Refined ✓';
    } catch (err) {
      statusEl.textContent = 'Failed: ' + (err && err.message ? err.message : String(err));
    } finally {
      buttonEl.disabled = false;
      buttonEl.textContent = 'Refine';
    }
  };

  const onCustomRefine = async () => {
    const modal = state.customModalEl;
    if (!modal) return;
    await refineInstructionInPlace({
      textarea: modal.querySelector(`.${SCRIPT_ID}-custom-ta`),
      statusEl: modal.querySelector(`.${SCRIPT_ID}-custom-refine-status`),
      buttonEl: modal.querySelector(`.${SCRIPT_ID}-custom-refine`),
    });
  };

  const onProfileInstructionRefine = async () => {
    const modal = state.profileEditEl;
    if (!modal) return;
    await refineInstructionInPlace({
      textarea: modal.querySelector(`.${SCRIPT_ID}-profile-instruction`),
      statusEl: modal.querySelector(`.${SCRIPT_ID}-profile-refine-status`),
      buttonEl: modal.querySelector(`.${SCRIPT_ID}-profile-refine`),
    });
  };

  const onCustomRun = () => {
    const modal = state.customModalEl;
    if (!modal) return;
    const instruction = modal.querySelector(`.${SCRIPT_ID}-custom-ta`).value.trim();
    if (!instruction) return;
    rememberCustomPrompt(instruction);
    hideCustomPromptModal();
    runRewriteWithInstruction(instruction);
  };

  const onCustomSaveAsProfile = () => {
    const modal = state.customModalEl;
    if (!modal) return;
    const instruction = modal.querySelector(`.${SCRIPT_ID}-custom-ta`).value.trim();
    if (!instruction) return;
    hideCustomPromptModal();
    showProfileEditor(null, { label: '', instruction });
  };

  // ---------------------------------------------------------------------
  // Profile editor (Marinara showEdit; no accent colour picker)
  // ---------------------------------------------------------------------

  const ensureProfileEditor = () => {
    if (state.profileEditEl && document.body.contains(state.profileEditEl)) return state.profileEditEl;
    state.profileEditEl = buildProfileEditor();
    document.body.appendChild(state.profileEditEl);
    wireProfileEditor(state.profileEditEl);
    return state.profileEditEl;
  };

  const buildProfileEditor = () => {
    const modal = document.createElement('div');
    modal.id = PROFILE_EDIT_ID;
    modal.dataset.visible = 'false';
    modal.setAttribute('role', 'dialog');
    modal.setAttribute('aria-label', 'Edit style profile');
    modal.innerHTML = `
      <div class="${SCRIPT_ID}-settings-backdrop" data-action="close"></div>
      <div class="${SCRIPT_ID}-settings-panel ${SCRIPT_ID}-profile-edit-panel">
        <div class="${SCRIPT_ID}-settings-header">
          <span class="${SCRIPT_ID}-settings-title ${SCRIPT_ID}-profile-edit-title">New Style</span>
          <button class="${SCRIPT_ID}-settings-close" type="button" aria-label="Close" data-action="close">×</button>
        </div>
        <div class="${SCRIPT_ID}-settings-body">
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">Name</span>
            <input type="text" class="${SCRIPT_ID}-input ${SCRIPT_ID}-profile-name" placeholder="e.g. Pirate Speak">
          </label>
          <label class="${SCRIPT_ID}-settings-row">
            <span class="${SCRIPT_ID}-settings-label">Instruction</span>
            <textarea class="${SCRIPT_ID}-input ${SCRIPT_ID}-profile-instruction"
                      placeholder="Rewrite the following text..."
                      aria-label="Profile instruction"></textarea>
          </label>
          <div class="${SCRIPT_ID}-refine-row">
            <button class="${SCRIPT_ID}-custom-refine ${SCRIPT_ID}-profile-refine" type="button"
                    title='Refine a rough instruction into one clear sentence — e.g. "shorter paragraphs" → a full rewrite instruction.'>Refine</button>
            <span class="${SCRIPT_ID}-custom-refine-status ${SCRIPT_ID}-profile-refine-status" aria-live="polite"></span>
          </div>
          <p class="${SCRIPT_ID}-modal-info ${SCRIPT_ID}-profile-format-hint">
            Tip: highlight text in the message bubble is rendered text — *italics* markers are usually already gone before the model sees them. Say explicitly if you want paragraph breaks kept.
          </p>
        </div>
        <div class="${SCRIPT_ID}-settings-foot">
          <button class="${SCRIPT_ID}-profile-save" type="button">Save</button>
          <button class="${SCRIPT_ID}-profile-delete" type="button" data-visible="false" style="display:none">Delete</button>
          <button class="${SCRIPT_ID}-settings-cancel" type="button" data-action="close">Cancel</button>
        </div>
      </div>
    `;
    return modal;
  };

  const wireProfileEditor = (modal) => {
    modal.querySelectorAll('[data-action="close"]').forEach((el) => {
      el.addEventListener('click', hideProfileEditor);
    });
    modal.querySelector(`.${SCRIPT_ID}-profile-save`).addEventListener('click', onProfileEditorSave);
    modal.querySelector(`.${SCRIPT_ID}-profile-delete`).addEventListener('click', onProfileEditorDelete);
    modal.querySelector(`.${SCRIPT_ID}-profile-refine`).addEventListener('click', onProfileInstructionRefine);
  };

  const showProfileEditor = (profile, prefill) => {
    const modal = ensureProfileEditor();
    modal.dataset.editId = profile ? profile.id : '';
    modal.querySelector(`.${SCRIPT_ID}-profile-edit-title`).textContent = profile ? 'Edit Style' : 'New Style';
    modal.querySelector(`.${SCRIPT_ID}-profile-name`).value =
      profile ? profile.label : ((prefill && prefill.label) || '');
    modal.querySelector(`.${SCRIPT_ID}-profile-instruction`).value =
      profile ? profile.instruction : ((prefill && prefill.instruction) || '');
    modal.querySelector(`.${SCRIPT_ID}-profile-refine-status`).textContent = '';
    const deleteBtn = modal.querySelector(`.${SCRIPT_ID}-profile-delete`);
    if (profile) {
      deleteBtn.style.display = '';
      deleteBtn.dataset.visible = 'true';
    } else {
      deleteBtn.style.display = 'none';
      deleteBtn.dataset.visible = 'false';
    }
    modal.dataset.visible = 'true';
    modal.style.display = 'flex';
    setTimeout(() => modal.querySelector(`.${SCRIPT_ID}-profile-name`).focus(), 0);
  };

  const hideProfileEditor = () => {
    if (!state.profileEditEl) return;
    state.profileEditEl.dataset.visible = 'false';
    state.profileEditEl.style.display = 'none';
    state.profileEditEl.dataset.editId = '';
  };

  const onProfileEditorSave = () => {
    const modal = state.profileEditEl;
    if (!modal) return;
    const label = modal.querySelector(`.${SCRIPT_ID}-profile-name`).value.trim();
    const instruction = modal.querySelector(`.${SCRIPT_ID}-profile-instruction`).value.trim();
    if (!label || !instruction) return;
    const editId = modal.dataset.editId || '';
    if (editId) {
      const idx = state.profiles.findIndex((entry) => entry.id === editId);
      if (idx >= 0) {
        state.profiles[idx] = { ...state.profiles[idx], label, instruction };
      }
    } else {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      state.profiles.push({ id, label, instruction });
      state.currentProfileId = id;
      saveLastProfile(id);
    }
    saveProfiles();
    renderProfileButtons();
    hideProfileEditor();
    setStatus(editId ? `Updated "${label}".` : `Saved "${label}" as a profile.`, 'ok');
  };

  const onProfileEditorDelete = () => {
    const modal = state.profileEditEl;
    if (!modal) return;
    const editId = modal.dataset.editId || '';
    if (!editId) return;
    hideProfileEditor();
    deleteProfileById(editId);
  };

  // ---------------------------------------------------------------------
  // Selection listener
  // ---------------------------------------------------------------------

  const evaluateSelection = () => {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return hidePopup();

    const range = sel.getRangeAt(0);
    const text = sel.toString().trim();
    if (text.length < 2) return hidePopup();

    const anchorEl =
      range.startContainer.nodeType === 1 ? range.startContainer : range.startContainer.parentElement;
    const messageEl = findMessageContext(anchorEl);
    if (!messageEl) return hidePopup();

    const next = { text, range, anchorEl, messageEl };
    const prev = state.selection;
    const selectionChanged =
      !prev || prev.text !== next.text || prev.messageEl !== next.messageEl;
    state.selection = next;
    showPopup(next, selectionChanged);
  };

  const handleSelection = debounce(evaluateSelection, 150);

  const initSelectionListener = () => {
    document.addEventListener('mouseup', handleSelection);
    document.addEventListener('selectionchange', handleSelection);
    document.addEventListener('mousedown', (e) => {
      if (state.popupEl && state.popupEl.contains(e.target)) return;
      if (state.modalEl && state.modalEl.contains(e.target)) return;
      if (state.customModalEl && state.customModalEl.contains(e.target)) return;
      if (state.profileEditEl && state.profileEditEl.contains(e.target)) return;
      if (state.ledgerEl && state.ledgerEl.contains(e.target)) return;
      hidePopup();
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        if (state.customModalEl && state.customModalEl.dataset.visible === 'true') {
          hideCustomPromptModal();
        } else if (state.profileEditEl && state.profileEditEl.dataset.visible === 'true') {
          hideProfileEditor();
        } else if (state.modalEl && state.modalEl.dataset.visible === 'true') {
          hideSettingsModal();
        } else {
          hidePopup();
        }
      }
      if (
        e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey &&
        e.key && e.key.toLowerCase() === 'r'
      ) {
        e.preventDefault();
        evaluateSelection();
      }
    });
  };

  // ---------------------------------------------------------------------
  // Style
  // ---------------------------------------------------------------------

  GM_addStyle(`
    #${POPUP_ID} {
      position: fixed;
      z-index: 100000;
      box-sizing: border-box;
      width: 380px;
      min-width: min(320px, calc(100vw - 16px));
      min-height: min(420px, calc(100vh - 16px));
      max-width: 100vw;
      max-height: 100vh;
      overflow: hidden;
      background: #1f1f1f;
      color: #fff;
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px;
      display: none;
      flex-direction: column;
      border: 1px solid #2a2a2a;
    }
    #${POPUP_ID}[data-visible="true"] { display: flex; }

    .${SCRIPT_ID}-header {
      display: flex;
      align-items: center;
      flex: 0 0 auto;
      gap: 4px;
      padding: 10px 12px;
      border-bottom: 1px solid #333;
      cursor: grab;
      user-select: none;
    }
    .${SCRIPT_ID}-header:active { cursor: grabbing; }
    .${SCRIPT_ID}-title {
      font-weight: 600;
      font-size: 13px;
      flex: 1;
    }
    .${SCRIPT_ID}-settings-cog,
    .${SCRIPT_ID}-close {
      background: transparent;
      border: none;
      color: #aaa;
      font-size: 16px;
      cursor: pointer;
      padding: 2px 6px;
      line-height: 1;
      border-radius: 4px;
    }
    .${SCRIPT_ID}-settings-cog:hover,
    .${SCRIPT_ID}-close:hover { color: #fff; background: #2a2a2a; }

    .${SCRIPT_ID}-body {
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      flex: 1 1 auto;
      min-height: 0;
      overflow-y: auto;
      gap: 8px;
    }

    .${SCRIPT_ID}-section-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #888;
    }
    .${SCRIPT_ID}-section-heading {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .${SCRIPT_ID}-profiles-reset {
      appearance: none;
      border: 0;
      background: transparent;
      color: #aaa;
      padding: 2px 0;
      font: inherit;
      font-size: 11px;
      cursor: pointer;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    .${SCRIPT_ID}-profiles-reset:hover { color: #fff; }
    .${SCRIPT_ID}-profiles-reset:focus-visible {
      outline: 2px solid #c9226e;
      outline-offset: 2px;
      border-radius: 2px;
    }

    .${SCRIPT_ID}-selection-preview {
      width: 100%;
      box-sizing: border-box;
      min-height: 48px;
      height: 96px;
      max-height: none;
      resize: vertical;
      overflow-y: auto;
      background: #121212;
      border: 1px solid #2a2a2a;
      border-radius: 6px;
      padding: 8px 10px;
      color: #d0d0d0;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.45;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-selection-preview[data-empty="true"] { color: #555; font-style: italic; }
    .${SCRIPT_ID}-selection-preview:focus { outline: 1px solid #c9226e; }

    .${SCRIPT_ID}-profiles {
      display: grid;
      grid-template-columns: 1fr 1fr;
      flex: 0 0 auto;
      gap: 6px;
      /* 13 profiles: keep 2-col grid; scroll instead of growing the popup */
      max-height: 168px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .${SCRIPT_ID}-profile-btn {
      background: #262626;
      color: #ccc;
      border: 1px solid #2f2f2f;
      padding: 7px 8px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 500;
      text-align: center;
      line-height: 1.25;
    }
    .${SCRIPT_ID}-profile-btn:hover { background: #2f2f2f; color: #fff; }
    .${SCRIPT_ID}-profile-btn[data-active="true"] {
      background: #c9226e;
      color: #fff;
      border-color: #c9226e;
    }
    .${SCRIPT_ID}-profile-actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      flex: 0 0 auto;
    }
    .${SCRIPT_ID}-custom-prompt,
    .${SCRIPT_ID}-new-profile {
      background: #1c1c1c;
      color: #ddd;
      border: 1px solid #333;
      border-radius: 6px;
      padding: 7px 8px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 600;
    }
    .${SCRIPT_ID}-custom-prompt:hover,
    .${SCRIPT_ID}-new-profile:hover {
      background: #262626;
      color: #fff;
      border-color: #444;
    }

    /* Length control row */
    .${SCRIPT_ID}-length-row {
      display: grid;
      grid-template-columns: auto 1fr auto;
      align-items: center;
      gap: 8px;
      padding: 4px 0 2px;
    }
    .${SCRIPT_ID}-length-toggle {
      display: flex;
      align-items: center;
      gap: 6px;
      cursor: pointer;
      font-size: 12px;
      color: #ccc;
      user-select: none;
    }
    .${SCRIPT_ID}-length-toggle input { display: none; }
    .${SCRIPT_ID}-length-switch {
      display: inline-block;
      width: 28px;
      height: 16px;
      background: #444;
      border-radius: 8px;
      position: relative;
      transition: background 0.15s;
    }
    .${SCRIPT_ID}-length-switch::after {
      content: '';
      position: absolute;
      top: 2px;
      left: 2px;
      width: 12px;
      height: 12px;
      background: #ddd;
      border-radius: 50%;
      transition: transform 0.15s;
    }
    .${SCRIPT_ID}-length-enabled:checked + .${SCRIPT_ID}-length-switch { background: #c9226e; }
    .${SCRIPT_ID}-length-enabled:checked + .${SCRIPT_ID}-length-switch::after { transform: translateX(12px); }
    .${SCRIPT_ID}-length-toggle-label { font-weight: 500; }

    .${SCRIPT_ID}-length-slider {
      width: 100%;
      accent-color: #c9226e;
      cursor: pointer;
    }
    .${SCRIPT_ID}-length-slider:disabled { opacity: 0.4; cursor: not-allowed; }

    .${SCRIPT_ID}-length-value {
      background: #262626;
      color: #ddd;
      border: 1px solid #2f2f2f;
      border-radius: 4px;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
      min-width: 48px;
      text-align: center;
      font-variant-numeric: tabular-nums;
    }
    .${SCRIPT_ID}-length-value:hover { background: #2f2f2f; }
    .${SCRIPT_ID}-length-value-input {
      background: #262626;
      color: #fff;
      border: 1px solid #c9226e;
      border-radius: 4px;
      padding: 3px 6px;
      font-size: 11px;
      font-weight: 600;
      width: 56px;
      text-align: center;
      font-variant-numeric: tabular-nums;
      font-family: inherit;
    }

    .${SCRIPT_ID}-rewrite {
      background: #c9226e;
      color: #fff;
      border: none;
      padding: 10px 12px;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 600;
      font-size: 13px;
    }
    .${SCRIPT_ID}-rewrite:disabled { cursor: not-allowed; opacity: 0.55; }

    .${SCRIPT_ID}-status {
      min-height: 16px;
      font-size: 11px;
      line-height: 1.4;
      color: #aaa;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-status[data-state="loading"] { color: #c9226e; }
    .${SCRIPT_ID}-status[data-state="error"]   { color: #ff7474; }
    .${SCRIPT_ID}-status[data-state="ok"]      { color: #6ed28a; }

    .${SCRIPT_ID}-result {
      width: 100%;
      min-height: 120px;
      max-height: none;
      flex: 1 1 120px;
      resize: vertical;
      background: #121212;
      color: #e8e8e8;
      border: 1px solid #2a2a2a;
      border-radius: 6px;
      padding: 8px 10px;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.45;
      box-sizing: border-box;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-result[data-empty="true"] { color: #555; font-style: italic; }
    .${SCRIPT_ID}-result:focus { outline: 1px solid #c9226e; }

    .${SCRIPT_ID}-resize-handle {
      position: absolute;
      right: 2px;
      bottom: 2px;
      z-index: 2;
      width: 20px;
      height: 20px;
      padding: 0;
      border: 0;
      border-radius: 3px;
      background:
        linear-gradient(135deg,
          transparent 0 48%,
          #777 49% 55%,
          transparent 56% 66%,
          #777 67% 73%,
          transparent 74%);
      opacity: 0.8;
      cursor: nwse-resize;
    }
    .${SCRIPT_ID}-resize-handle:hover { opacity: 1; }
    .${SCRIPT_ID}-resize-handle:focus-visible {
      outline: 2px solid #c9226e;
      outline-offset: 1px;
      opacity: 1;
    }

    @media (prefers-reduced-motion: reduce) {
      #${POPUP_ID},
      .${SCRIPT_ID}-resize-handle,
      .${SCRIPT_ID}-selection-preview,
      .${SCRIPT_ID}-result,
      .${SCRIPT_ID}-custom-ta,
      .${SCRIPT_ID}-profile-instruction {
        transition: none !important;
      }
    }

    .${SCRIPT_ID}-copy {
      background: #444;
      color: #fff;
      border: none;
      padding: 8px 12px;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 500;
      font-size: 12px;
    }
    .${SCRIPT_ID}-copy:disabled { cursor: not-allowed; opacity: 0.55; }

    .${SCRIPT_ID}-hint { font-size: 11px; color: #888; line-height: 1.4; }

    /* Ledger view */
    #${LEDGER_ID} {
      position: fixed;
      z-index: 100002;
      width: 420px;
      max-width: 92vw;
      max-height: 92vh;
      overflow-y: auto;
      background: #1f1f1f;
      color: #fff;
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5);
      font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      font-size: 13px;
      display: none;
      flex-direction: column;
      border: 1px solid #2a2a2a;
    }
    #${LEDGER_ID}[data-visible="true"] { display: flex; }
    .${SCRIPT_ID}-ledger-header {
      display: flex;
      align-items: center;
      padding: 10px 12px;
      border-bottom: 1px solid #333;
      cursor: grab;
      user-select: none;
    }
    .${SCRIPT_ID}-ledger-header:active { cursor: grabbing; }
    .${SCRIPT_ID}-ledger-title {
      flex: 1;
      font-weight: 600;
      font-size: 13px;
    }
    .${SCRIPT_ID}-ledger-cancel {
      background: transparent;
      border: none;
      color: #aaa;
      font-size: 18px;
      cursor: pointer;
      padding: 0 6px;
      line-height: 1;
      border-radius: 4px;
    }
    .${SCRIPT_ID}-ledger-cancel:hover { color: #fff; background: #2a2a2a; }
    .${SCRIPT_ID}-ledger-body {
      padding: 12px 14px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .${SCRIPT_ID}-ledger-status {
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #c9226e;
    }
    .${SCRIPT_ID}-ledger-status[data-state="idle"] { color: #6ed28a; }
    .${SCRIPT_ID}-ledger-status[data-state="error"] { color: #ff7474; }
    .${SCRIPT_ID}-ledger-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      max-height: 320px;
      overflow-y: auto;
    }
    .${SCRIPT_ID}-ledger-row {
      background: #161616;
      border: 1px solid #262626;
      border-radius: 6px;
      padding: 8px 10px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .${SCRIPT_ID}-ledger-row[data-status="done"]    { border-color: #2f5a35; }
    .${SCRIPT_ID}-ledger-row[data-status="error"]   { border-color: #6a2929; }
    .${SCRIPT_ID}-ledger-row[data-status="running"] { border-color: #c9226e; }
    .${SCRIPT_ID}-ledger-row[data-status="skipped"] { border-color: #5a4a1d; }
    .${SCRIPT_ID}-ledger-row-header {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .${SCRIPT_ID}-ledger-row-badge {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.06em;
      text-transform: uppercase;
      color: #aaa;
    }
    .${SCRIPT_ID}-ledger-row[data-status="done"]    .${SCRIPT_ID}-ledger-row-badge { color: #6ed28a; }
    .${SCRIPT_ID}-ledger-row[data-status="error"]   .${SCRIPT_ID}-ledger-row-badge { color: #ff7474; }
    .${SCRIPT_ID}-ledger-row[data-status="running"] .${SCRIPT_ID}-ledger-row-badge { color: #c9226e; }
    .${SCRIPT_ID}-ledger-row[data-status="skipped"] .${SCRIPT_ID}-ledger-row-badge { color: #d4b04e; }
    .${SCRIPT_ID}-ledger-row-actions {
      margin-left: auto;
      display: flex;
      gap: 4px;
    }
    .${SCRIPT_ID}-ledger-row-retry,
    .${SCRIPT_ID}-ledger-row-skip {
      background: #2a2a2a;
      color: #ddd;
      border: none;
      padding: 3px 8px;
      border-radius: 4px;
      cursor: pointer;
      font-size: 11px;
    }
    .${SCRIPT_ID}-ledger-row-retry:hover,
    .${SCRIPT_ID}-ledger-row-skip:hover { background: #333; color: #fff; }
    .${SCRIPT_ID}-ledger-row-retry:disabled,
    .${SCRIPT_ID}-ledger-row-skip:disabled { opacity: 0.4; cursor: not-allowed; }
    .${SCRIPT_ID}-ledger-row-preview {
      font-size: 11px;
      line-height: 1.4;
      color: #888;
      max-height: 80px;
      overflow-y: auto;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-ledger-row[data-status="done"] .${SCRIPT_ID}-ledger-row-preview { color: #d0d0d0; }
    .${SCRIPT_ID}-ledger-hint {
      font-size: 11px;
      color: #888;
      line-height: 1.4;
    }

    /* Apply (Step 5) */
    .${SCRIPT_ID}-result-actions {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 6px;
      align-items: center;
    }
    .${SCRIPT_ID}-apply {
      background: #2a4a78;
      color: #fff;
      border: none;
      padding: 8px 12px;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 600;
      font-size: 12px;
      white-space: nowrap;
    }
    .${SCRIPT_ID}-apply:hover:not(:disabled) { background: #355c92; }
    .${SCRIPT_ID}-apply:disabled { cursor: not-allowed; opacity: 0.55; }

    .${SCRIPT_ID}-apply-review-wrap {
      display: flex;
      flex-direction: column;
      gap: 6px;
      padding: 8px;
      border: 1px dashed #c9226e;
      border-radius: 8px;
      background: #161616;
    }
    .${SCRIPT_ID}-apply-review-wrap[data-visible="false"] { display: none; }
    .${SCRIPT_ID}-apply-preview-label {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      text-transform: uppercase;
      color: #c9226e;
    }
    .${SCRIPT_ID}-apply-splice {
      width: 100%;
      min-height: 96px;
      max-height: 200px;
      resize: vertical;
      background: #121212;
      color: #e8e8e8;
      border: 1px solid #2a2a2a;
      border-radius: 6px;
      padding: 6px 8px;
      font-family: inherit;
      font-size: 12px;
      line-height: 1.4;
      box-sizing: border-box;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-apply-splice[data-empty="true"]::placeholder { color: #555; font-style: italic; }
    .${SCRIPT_ID}-apply-splice:focus { outline: 1px solid #c9226e; }
    .${SCRIPT_ID}-apply-actions {
      display: flex;
      gap: 6px;
      justify-content: flex-end;
    }
    .${SCRIPT_ID}-apply-discard {
      background: #6a2929;
      color: #fff;
      border: none;
      padding: 5px 10px;
      border-radius: 6px;
      cursor: pointer;
      font-weight: 500;
      font-size: 11px;
    }
    .${SCRIPT_ID}-apply-discard:hover { background: #843333; }

    .${SCRIPT_ID}-apply-status {
      min-height: 16px;
      font-size: 11px;
      line-height: 1.4;
      color: #aaa;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-apply-status[data-state="loading"] { color: #c9226e; }
    .${SCRIPT_ID}-apply-status[data-state="error"]   { color: #ff7474; }
    .${SCRIPT_ID}-apply-status[data-state="ok"]      { color: #6ed28a; }

    /* Settings modal */
    #${MODAL_ID} {
      position: fixed;
      inset: 0;
      z-index: 100001;
      display: none;
      align-items: center;
      justify-content: center;
    }
    #${MODAL_ID}[data-visible="true"] { display: flex; }
    #${CUSTOM_MODAL_ID},
    #${PROFILE_EDIT_ID} {
      position: fixed;
      inset: 0;
      z-index: 100002;
      display: none;
      align-items: center;
      justify-content: center;
    }
    #${CUSTOM_MODAL_ID}[data-visible="true"],
    #${PROFILE_EDIT_ID}[data-visible="true"] { display: flex; }
    .${SCRIPT_ID}-settings-backdrop {
      position: absolute;
      inset: 0;
      background: rgba(0, 0, 0, 0.55);
    }
    .${SCRIPT_ID}-settings-panel {
      position: relative;
      width: 460px;
      max-width: 92vw;
      max-height: 90vh;
      overflow-y: auto;
      background: #1f1f1f;
      color: #fff;
      border-radius: 12px;
      box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5);
      border: 1px solid #2a2a2a;
      display: flex;
      flex-direction: column;
    }
    .${SCRIPT_ID}-settings-header {
      display: flex;
      align-items: center;
      padding: 12px 14px;
      border-bottom: 1px solid #333;
    }
    .${SCRIPT_ID}-settings-title {
      font-weight: 600;
      font-size: 13px;
      flex: 1;
    }
    .${SCRIPT_ID}-settings-close {
      background: transparent;
      border: none;
      color: #aaa;
      font-size: 18px;
      cursor: pointer;
      padding: 0 6px;
      line-height: 1;
      border-radius: 4px;
    }
    .${SCRIPT_ID}-settings-close:hover { color: #fff; background: #2a2a2a; }

    .${SCRIPT_ID}-settings-body {
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .${SCRIPT_ID}-settings-row {
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12px;
    }
    .${SCRIPT_ID}-settings-label { color: #ccc; font-weight: 500; }
    .${SCRIPT_ID}-settings-hint { color: #777; font-weight: 400; margin-left: 4px; }
    .${SCRIPT_ID}-settings-check-row { flex-direction: row; align-items: flex-start; }
    .${SCRIPT_ID}-settings-check {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      cursor: pointer;
    }
    .${SCRIPT_ID}-settings-check input { margin-top: 2px; flex-shrink: 0; }
    .${SCRIPT_ID}-input {
      width: 100%;
      box-sizing: border-box;
      background: #121212;
      color: #fff;
      border: 1px solid #2f2f2f;
      border-radius: 6px;
      padding: 8px 10px;
      font-family: inherit;
      font-size: 13px;
    }
    select.${SCRIPT_ID}-input {
      appearance: auto;
      cursor: pointer;
    }
    .${SCRIPT_ID}-input:focus { outline: 1px solid #c9226e; border-color: #c9226e; }

    .${SCRIPT_ID}-modal-info {
      margin: 0;
      font-size: 11px;
      color: #888;
      line-height: 1.5;
    }
    .${SCRIPT_ID}-custom-panel,
    .${SCRIPT_ID}-profile-edit-panel {
      width: min(440px, 92vw);
    }
    .${SCRIPT_ID}-custom-ta,
    .${SCRIPT_ID}-profile-instruction {
      min-height: 80px;
      height: 96px;
      resize: vertical;
      line-height: 1.45;
    }
    .${SCRIPT_ID}-profile-instruction { min-height: 110px; height: 110px; }
    .${SCRIPT_ID}-refine-row {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .${SCRIPT_ID}-custom-refine,
    .${SCRIPT_ID}-customs-use,
    .${SCRIPT_ID}-customs-delete {
      background: #2a2a2a;
      color: #ddd;
      border: none;
      border-radius: 4px;
      padding: 4px 8px;
      cursor: pointer;
      font-size: 11px;
      font-weight: 600;
      flex: 0 0 auto;
    }
    .${SCRIPT_ID}-custom-refine:hover,
    .${SCRIPT_ID}-customs-use:hover { background: #333; color: #fff; }
    .${SCRIPT_ID}-customs-delete { color: #ffb0b0; }
    .${SCRIPT_ID}-customs-delete:hover { background: #4a2222; color: #fff; }
    .${SCRIPT_ID}-custom-refine:disabled { opacity: 0.55; cursor: not-allowed; }
    .${SCRIPT_ID}-custom-refine-status {
      font-size: 10px;
      color: #888;
      line-height: 1.3;
    }
    .${SCRIPT_ID}-customs-wrap {
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .${SCRIPT_ID}-customs-list {
      max-height: 130px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .${SCRIPT_ID}-customs-row {
      display: flex;
      align-items: flex-start;
      gap: 6px;
      padding: 6px 8px;
      background: #161616;
      border: 1px solid #2a2a2a;
      border-radius: 8px;
    }
    .${SCRIPT_ID}-customs-text {
      flex: 1;
      font-size: 11px;
      color: #ddd;
      line-height: 1.4;
      white-space: pre-wrap;
      word-break: break-word;
    }
    .${SCRIPT_ID}-custom-run,
    .${SCRIPT_ID}-custom-save-profile,
    .${SCRIPT_ID}-profile-save {
      flex: 1;
      padding: 8px 12px;
      border-radius: 6px;
      border: none;
      cursor: pointer;
      font-weight: 600;
      font-size: 13px;
      background: #c9226e;
      color: #fff;
    }
    .${SCRIPT_ID}-custom-save-profile {
      background: #2a4a78;
    }
    .${SCRIPT_ID}-profile-delete {
      flex: 1;
      padding: 8px 12px;
      border-radius: 6px;
      border: none;
      cursor: pointer;
      font-weight: 600;
      font-size: 13px;
      background: #6a2929;
      color: #fff;
    }
    .${SCRIPT_ID}-profile-delete:hover { background: #823333; }

    .${SCRIPT_ID}-settings-foot {
      display: flex;
      gap: 8px;
      padding: 12px 14px;
      border-top: 1px solid #333;
    }
    .${SCRIPT_ID}-settings-save,
    .${SCRIPT_ID}-settings-cancel {
      flex: 1;
      padding: 8px 12px;
      border-radius: 6px;
      border: none;
      cursor: pointer;
      font-weight: 600;
      font-size: 13px;
    }
    .${SCRIPT_ID}-settings-save {
      background: #c9226e;
      color: #fff;
    }
    .${SCRIPT_ID}-settings-cancel {
      background: #444;
      color: #fff;
    }
  `);

  // ---------------------------------------------------------------------
  // Boot
  // ---------------------------------------------------------------------

  const boot = () => {
    if (!document.body) {
      return setTimeout(boot, 50);
    }
    state.config = loadConfig();
    state.profiles = loadProfiles();
    state.customs = loadCustoms();
    state.currentProfileId = loadLastProfile();
    initSpaAwareness();
    initSelectionListener();
    log('v0.7.7 loaded on', state.currentUrl);
  };

  boot();
})();