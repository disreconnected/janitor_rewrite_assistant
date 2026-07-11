# JanitorAI Rewrite Assistant — Recon Findings

Companion technical notes for selector and Edit→Save recon.

This document records what recon actually turned up before any code is written. It is meant to be durable: future sessions start here.

Recon was done without an authenticated janitorai.com session (browser-MCP tooling unavailable in this environment; WebFetch against `janitorai.com/` timed out because the SPA is heavy to render server-side). The big discovery is that the community has already shipped the exact script we needed to study — Greasy Fork #551458, the "Automatic Message Formatting Corrector" by accforfaciet, version 10.9, ~29 KB, 769 installs. Its `executeFormat()` function drives JanitorAI's Edit → Save UI the same way our rewrite assistant will, so its selectors and React-input trick are directly transferable.

---

## Status of the original plan's five unverified items

| # | Plan item | Status | Evidence |
|---|---|---|---|
| 1 | Current DOM structure of a chat message (class names, contenteditable / textarea / div during Edit mode) | **Verified, with one caveat** | Format Corrector v10.9 (`executeFormat()`, `agent-tools/cfd2ba5e-...txt`) treats Edit-mode input as a `<textarea>` and the entire splice is built around it. Caveat: real-message selection goes back from `selection.focusNode` to the *specific* message container — the script just takes the last edit button (`querySelectorAll(...)[allEditButtons.length - 1]`), so we'll need to extend it. |
| 2 | Whether Edit mode preserves formatting (asterisks, line breaks) | **High confidence, partial verify** | Textarea uses native `value` setter + React's value tracker (see "React input trick" below). Asterisks and `\n` are plain text in a `<textarea>` value, so they round-trip by default. The format corrector's whole purpose is mass-replacing asterisks → this would be impossible if Edit normalizes them. **Still want one fresh round-trip test by the user before relying on it for splice correctness.** |
| 3 | SPA navigation event availability | **Verified** | `itsfantomas/janitor-exporter` README explicitly says: "Uses a 1-second `setInterval` to detect URL changes (no `popstate` available in the JanitorAI SPA) and re-renders the panel accordingly." Same pattern recommended in the existing format corrector (uses MutationObserver + DOM polling). |
| 4 | Whether JanitorAI's CSP blocks `blob:`-script or eval-based code loading | **Still unverified** | Cannot test without authenticated browser. Not currently a blocker because (a) our build runs as a userscript, not as dynamically-loaded JS, and (b) Marinara's blob-loader pattern is irrelevant to a userscript. Only matters if we later want to load external code at runtime. |
| 5 | Rate limiting / anti-automation on rapid Edit/Save | **Still unverified** | Cannot test without authenticated browser, and rate limits by definition only trigger after many actions. The format corrector does one Edit/Save per click with no observed throttling, but it isn't doing them in a tight loop. Recommend user does a manual test with 5–10 successive edits, ~1s apart, with devtools Network tab open. |

**Net effect of recon:** items 1, 2 (partial), 3 are de-risked. Items 4 and 5 remain user-gated and are not gating the build (only the auto-apply logic, step 5 of the build order).

---

## Verified splice contract (Edit → mutate → Save)

This is the single most important finding. It is the exact API our userscript must speak.

```js
// From "Janitor AI - Automatic Message Formatting Corrector (Settings Menu)" v10.9
// File: agent-tools/cfd2ba5e-5c44-4b59-9da5-13a9caeb0d8d.txt (lines 41-43, 177-217)

const EDIT_BUTTON_SELECTOR =
  'button[title="Edit Message"], button[aria-label="Edit"]';

const TEXT_AREA_SELECTOR =
  'textarea[class*="_autoResizeTextarea"], textarea[placeholder^="Type a message"], textarea[style*="font-size: 16px"]';

const CONFIRM_BUTTON_SELECTOR =
  'button[aria-label="Confirm"], button[aria-label="Save"], button[aria-label*="Confirm"], button[aria-label*="Save"]';
```

Other useful attribute-based selectors the format corrector uses:

| Purpose | Selector |
|---|---|
| Per-message top controls | `[class*="messageControls"], [class*="_messageControls_"]` |
| Per-message footer / Next button | `button[aria-label="Next"]` |
| Global top menu (settings trigger) | `[class*="menuWrapper"], [class*="_menuWrapper_"]` |

### What this means for the rewrite assistant

- Opening edit: `lastEditButton.click()` — works, but for us this must be the edit button that belongs to **the message containing the user's selection**, not the last one. We have to walk from `selection.focusNode` up through the DOM until we find a sibling of an edit button (i.e. find the message container that owns this edit button).
- Mounting wait: empirical `await new Promise(r => setTimeout(r, 600))` after click before the textarea appears.
- Mutation-driven poll: `waitForElement(selector, 5000)` observes `document.body` with `{childList:true, subtree:true, attributes:true}` — use the same pattern for any element we need to find post-action.
- Save: query the confirm/save button via its `aria-label`, `.click()`. After click the textarea is unmounted; we don't need to wait for it to go away, but we should verify the message text updated on screen before showing success.

### The React value-setter trick (critical)

Without this, programmatic edit on a React-controlled textarea silently fails — React re-renders the input back to its controlled `value` on the next tick. The format corrector uses this idiom (line 207-209):

```js
const nativeInputValueSetter =
  Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
nativeInputValueSetter.call(textField, newText);
textField.dispatchEvent(new Event('input', { bubbles: true }));
```

Same trick is documented in many places for React-internal-inputs. **Mandatory in our splice implementation.** Without `dispatchEvent(new Event('input', { bubbles: true }))` the Save action will save the unchanged content.

---

## SPA / routing pattern

Two independent confirmations, both pointing at the same approach:

- **janitor-exporter**: 1-second `setInterval` polling `location.href`, re-renders the floating panel when the URL changes.
- **format corrector**: MutationObserver on `document.body` with `childList:true, subtree:true` — the script re-attaches its injected DOM and re-wires event listeners whenever children change. Default `setTimeout`/`setInterval` URL polling is unnecessary because MutationObserver catches it organically.

For our app, MutationObserver is the cleaner primitive — most "the URL changed" effects on janitorai.com manifest as the relevant DOM nodes being unmounted and re-mounted, which MutationObserver sees immediately. Combine with a low-frequency `setInterval` on `location.href` as a backstop (catches the rare case where the new route re-uses the same DOM node with new content).

`@match *://janitorai.com/chats/*` is the conventional scope. `@run-at document-idle` matches existing scripts.

---

## Internal API / auth surface (peripheral — not on the build's critical path)

Found while reading janitor-exporter. Keep in the back of our head; not used by v1.

- **Auth:** Bearer token in `Authorization: Bearer <token>` headers. Three fallback sources: `Proxy(window.fetch)` interception, Supabase chunked cookies `sb-auth-auth-token.*` (base64 + URL-safe), and `localStorage` scan for `sb-*-auth-token`.
- **Chat fetch:** `GET /hampter/chats/{id}` with the Bearer token returns full chat history. We do not need to call this — the splice approach drives the Edit-mode textarea. But it means a fallback "fetch source of truth and diff against DOM" path is possible if Edit-mode preservation turns out to be lossy.
- **Character data:** Scrape inline `<script>` tags that contain `window.mbxM.push(...)` calls, or read `window._storeState_`.

For v1 we explicitly do **not** call any internal API. Auth is on the user (they have a janitorai.com session); we only touch the DOM.

---

## Other DOM / SPA realities (from web research)

Cross-confirmed across multiple sources:

- JanitorAI uses obfuscated class names (`css-xxxxxx`-style) that are not stable across deploys. **Do not write CSS selectors based on class names.** Use `aria-label`, `title`, `placeholder`, `[role=...]`, and attribute prefixes that contain stable substrings (`[class*="..."]` only as a last resort).
- The site uses React and frequently updates the DOM. MutationObserver is the only safe primitive for "wait for X to appear."
- "Updates break userscripts every few months" — build for selector-attragm, not class names. Plan for refreshes every quarter.

---

## Things only the user can verify in their own browser session

These are short, time-boxed checks. Not auto-blocking the build, but worth running before we ship the rewrite-splice milestone.

1. **Format preservation round-trip** (gates build step 5):
   - In any chat, open DevTools console.
   - Find an edit button using the selector above, click it.
   - Change the textarea value (using the React setter trick) to a string with literal asterisks and a literal `\n`.
   - Click Save, wait for re-render.
   - Inspect the message element on screen — does it render with asterisks intact and a line break?
   - Bonus: reload the page and verify it still looks right (proves the server stored the same bytes).

2. **CSP posture** (gates decision on whether we can `import()` external code; lower priority for v1):
   - DevTools → Network tab → reload janitorai.com → click the top-level document → Response Headers → check `content-security-policy` for `script-src`. Specifically look for `unsafe-eval`, `blob:`, `'strict-dynamic'`.

3. **Rate-limit smoke test** (gates auto-apply loop in build step 5):
   - In console: write a 30-line script that drives `Edit → setValue → Save` on `allEditButtons[N-1]` 10 times, ~1s apart.
   - Watch Network tab; look for any 429 / 403 response or a captcha/cookie challenge appearing. If you see one, we add backoff. If clean, we're fine.

Each test is ~2 minutes. Run them once and capture results.

---

## Implications for the plan's build order (numbers preserved)

The plan's order still works. Recon changes:

- **Step 1 (Recon pass):** Largely done by this document. Steps under "Things only the user can verify" remain, but they are short and don't gate step 2.
- **Step 2 (Minimal skeleton):** Can proceed. Use `MutationObserver` as primary, `setInterval` URL-poll as backstop. Floating popup with hand-rolled CSS (no framework). Selection listener is `document.addEventListener('mouseup', ...)` with a debounced check that `selection.toString().trim()` is non-empty and `selection.anchorNode` is inside an element that walks up to a known message container.
- **Step 3 (Model wiring):** Direct API mode port + `GM_xmlhttpRequest` (bypasses page CORS). Show raw result + Copy button. No auto-apply. **No new recon needed.**
- **Step 4 (Length control + Ledger Pattern):** Pure logic, no new recon needed.
- **Step 5 (Auto-apply via Edit→Save):** First relying on the format corrector's trick. Add manual-review-before-save fallback from day one. Run the format-preservation test above before shipping this milestone.
- **Step 6 (Persistence):** Plan said `GM_setValue`; the format corrector uses `localStorage` with key-prefix scoping. Either is fine — `GM_setValue` is more private (browser-level rather than page-level). Keep the plan's choice.

---

## Reference scripts (for future maintenance)

- **Greasy Fork #551458** — `Janitor AI - Automatic Message Formatting Corrector (Settings Menu)` by accforfaciet. v10.9, MIT. Source saved at `agent-tools/cfd2ba5e-...txt`. Watch for upstream selector changes; this is the closest sibling project.
- **janitor-exporter** — https://github.com/itsfantomas/janitor-exporter — Format and CSP guidance, Bearer-token recipe, SPA polling pattern.
- **Custodian** — https://github.com/MagicET/Custodian — minor; no public CSP / selector hints of interest beyond what we have.
- **Gist `b8782ce06b6d0eed2e2a5e7a6923ca19` by rp-coderer** — earlier or alternate revision of the format corrector with the same selector set, useful as a cross-check if v10.9 ever breaks.

---

*Prepared 2026-07-10. Re-run a partial recon whenever janitorai.com visibly changes (class names, new chat-room theme, message controls layout).*
