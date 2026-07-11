# JanitorAI Rewrite Assistant

A Tampermonkey / Violentmonkey userscript that brings a highlight-to-rewrite workflow to [JanitorAI](https://janitorai.com/) chats.

Select text in a bot message, ask **your own** OpenAI-compatible LLM endpoint to rewrite it, then apply the result back into the message through JanitorAI’s native Edit → Save flow.

[![Install userscript](https://img.shields.io/badge/Install-userscript-2ea44f?style=for-the-badge&logo=tampermonkey&logoColor=white)](https://raw.githubusercontent.com/disreconnected/janitor_rewrite_assistant/main/src/janitorai-rewrite-assistant.user.js)

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click **Install userscript** above (or open the [raw `.user.js` file](https://raw.githubusercontent.com/disreconnected/janitor_rewrite_assistant/main/src/janitorai-rewrite-assistant.user.js)).
3. Confirm the manager’s install prompt.
4. Open any JanitorAI chat (`https://janitorai.com/chats/…`), highlight text in a message, and use the popup.
5. Open **Settings** (⚙) and set your API URL + model name before rewriting.

With Tampermonkey / Violentmonkey installed, opening a raw `.user.js` URL on GitHub triggers the install UI automatically.

## Requirements

- Tampermonkey or Violentmonkey
- An **OpenAI-compatible** chat-completions endpoint (Ollama, LM Studio, OpenAI, OpenRouter, a local proxy, etc.)

This tool is **BYO model access**. It does not include, host, or proxy any LLM. API keys stay in your userscript storage via `GM_setValue` and are sent only to the URL you configure.

## Features (v0.6.1)

- **13 built-in style profiles** (Expand, Compress, Inner Thoughts, Convert to Dialogue, and more)
- **Custom prompt** (one-off instruction) with **Refine**, past-prompt history, and **Save as profile**
- **New / Edit Style** profile editor; built-ins and customs share one list
- **Reset to defaults** for the original 13 profiles (customs kept)
- **Length control** and the **Ledger Pattern** for oversized selections
- **Apply to message** via Edit → Save (manual review by default; optional auto-apply in Settings)
- Resizable popup, Selection pane, and Result pane, with persisted size/position

## Attribution

This project ports the highlight-to-rewrite workflow from **[Beeopo/Marinara-Rewrite](https://github.com/Beeopo/Marinara-Rewrite)** (MIT) into a userscript for JanitorAI.

JanitorAI is a closed React SPA with no Marinara Engine–style extension API, so the integration layer is rebuilt against the live DOM (selection popup, Edit→Save splice, SPA awareness). Model-facing pieces are lifted from Marinara-Rewrite where noted in the source, including:

- Shared rewrite system prompt (`REWRITE_SYS`)
- The 13 built-in style profile instructions (`DEF_PROFILES`)
- Custom Prompt / Refine system prompt
- Length-control math and Ledger Pattern ideas

Please keep that attribution if you fork or redistribute.

## Known limitations

- **Manual review is the recommended default.** Auto-apply can click Save for you, but a wrong splice (especially with markdown emphasis boundaries) is harder to undo once saved. Leave Auto-apply off unless you trust the result.
- **JanitorAI Terms of Use** prohibit “automated systems, bots, or scripts to access the Platform without authorization.” Community UI-enhancement userscripts are widely used on the site; this note is for awareness, not legal advice. See [janitorai.com/term](https://janitorai.com/term).

## Development

```text
janitor_rewrite_assistant/
  src/janitorai-rewrite-assistant.user.js   # the userscript
  src/lib/splice.js                         # splice helpers (canonical for Node tests)
  test/splice-boundary.test.js              # splice harness (no browser required)
  docs/recon-findings.md                    # DOM / Edit→Save recon notes
  LICENSE
  README.md
```

Run the splice harness:

```bash
node test/splice-boundary.test.js
```

The userscript is a **single file** — paste `src/janitorai-rewrite-assistant.user.js` into Tampermonkey (or use the Install badge). Splice helpers are inlined; keep them in sync with `src/lib/splice.js` via `node scripts/inline-splice.js` when you change the algorithm.
## License

[MIT](./LICENSE) — copyright disreconnected; portions derived from [Beeopo/Marinara-Rewrite](https://github.com/Beeopo/Marinara-Rewrite) (MIT, Copyright (c) 2026 Beeopo).
