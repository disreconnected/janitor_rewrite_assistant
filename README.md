# JanitorAI Rewrite Assistant

A Tampermonkey / Violentmonkey userscript that brings a highlight-to-rewrite workflow to [JanitorAI](https://janitorai.com/) chats.

Select text in a bot message, ask **your own** LLM endpoint to rewrite it (OpenAI-compatible **or** native Anthropic Messages API), then apply the result back into the message through JanitorAI’s native Edit → Save flow.

[![Install userscript](https://img.shields.io/badge/Install-userscript-2ea44f?style=for-the-badge&logo=tampermonkey&logoColor=white)](https://raw.githubusercontent.com/disreconnected/janitor_rewrite_assistant/main/src/janitorai-rewrite-assistant.user.js)

## Install

1. Install [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Click **Install userscript** above (or open the [raw `.user.js` file](https://raw.githubusercontent.com/disreconnected/janitor_rewrite_assistant/main/src/janitorai-rewrite-assistant.user.js)).
3. Confirm the manager’s install prompt.
4. Open any JanitorAI chat (`https://janitorai.com/chats/…`), highlight text in a message, and use the popup.
5. Open **Settings** (⚙), pick a **Provider**, and set URL / model / key before rewriting.

With Tampermonkey / Violentmonkey installed, opening a raw `.user.js` URL on GitHub triggers the install UI automatically.

## Requirements

- Tampermonkey or Violentmonkey
- **BYO model access** — one of:
  - An **OpenAI-compatible** chat-completions endpoint (Ollama, LM Studio, OpenAI, OpenRouter, local proxy, …), **or**
  - A native **Anthropic Messages API** endpoint (`https://api.anthropic.com/v1` or a compatible proxy) plus an Anthropic API key

This tool does not include, host, or proxy any LLM. Keys stay in userscript storage via `GM_setValue` and are sent only to the URL you configure. See [docs/provider-integration.md](docs/provider-integration.md).

## Features (v0.7.7)

- **OpenAI-compatible** and **native Anthropic** providers (configurable Anthropic base URL)
- **13 built-in style profiles** (Expand, Compress, Inner Thoughts, Convert to Dialogue, and more)
- **Custom prompt** (one-off instruction) with **Refine**, past-prompt history, and **Save as profile**
- **New / Edit Style** profile editor; built-ins and customs share one list
- **Reset to defaults** for the original 13 profiles (customs kept)
- **Length control** and the **Ledger Pattern** for oversized selections
- **Apply to message** via Edit → Save (manual review by default; optional auto-apply in Settings), with a page-realm write + React-handler sync so short-paragraph rewrites survive JanitorAI’s controlled editor
- Resizable popup, Selection pane, and Result pane, with persisted size/position

> ### Apply to message — current known issue (v0.7.7)
> Recent JanitorAI build changes can cause Apply to revert the edit panel even after the rewrite lands successfully (single `\n` line breaks or the full splice may be discarded by JanitorAI’s controlled-textarea re-render). v0.7.7 normalizes lone newlines to blank-line paragraph breaks, writes the value through the page-realm native setter, dispatches native `input`/`change` events with `composed: true`, and synchronously invokes the textarea’s attached React `onChange` / `onInput` handlers before reporting success. The Apply status line now reports the retry count, final character count, and whether React sync ran. If Apply still reverts, copy the result and paste into the edit box manually.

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
- **Anthropic `max_tokens`:** if a rewrite is truncated, raise **Max output tokens** in Settings (the result includes a truncation note when `stop_reason` is `max_tokens`).
- **JanitorAI Terms of Use** prohibit “automated systems, bots, or scripts to access the Platform without authorization.” Community UI-enhancement userscripts are widely used on the site; this note is for awareness, not legal advice. See [janitorai.com/term](https://janitorai.com/term).

## Development

```text
janitor_rewrite_assistant/
  src/janitorai-rewrite-assistant.user.js   # the userscript (single-file install)
  src/lib/splice.js                         # splice helpers (canonical for Node tests)
  src/lib/providers.js                      # OpenAI + Anthropic adapters (canonical)
  test/splice-boundary.test.js
  test/provider-adapter.test.js
  scripts/inline-splice.js
  scripts/inline-providers.js
  docs/recon-findings.md
  docs/provider-integration.md
  LICENSE
  README.md
```

```bash
node test/splice-boundary.test.js
node test/provider-adapter.test.js
```

After editing `src/lib/providers.js` or `src/lib/splice.js`, re-inline into the userscript:

```bash
node scripts/inline-providers.js
node scripts/inline-splice.js
```

## License

[MIT](./LICENSE) — copyright disreconnected; portions derived from [Beeopo/Marinara-Rewrite](https://github.com/Beeopo/Marinara-Rewrite) (MIT, Copyright (c) 2026 Beeopo).
