# Provider integration

JanitorAI Rewrite Assistant talks to LLMs through **your** endpoint. It does not host or proxy models. Transport always uses `GM_xmlhttpRequest` (CORS bypass from the page).

## Providers

| Provider | Config value | Default endpoint | Auth |
|----------|--------------|------------------|------|
| OpenAI-compatible | `openai-compatible` | *(required — you set it)* | Optional `Authorization: Bearer …` |
| Anthropic Messages | `anthropic` | `https://api.anthropic.com/v1/messages` if URL blank | Required `x-api-key` + `anthropic-version: 2023-06-01` |

Legacy installs without `apiProvider` migrate to **OpenAI-compatible**.

### OpenAI-compatible

Accepted URL shapes (normalized to `…/chat/completions`):

- `http://127.0.0.1:11434/v1`
- `https://api.openai.com/v1`
- full `…/chat/completions`

Request body uses `messages` with `system` + `user`, `temperature`, `stream: false`.

If you want Anthropic **models** without the native Messages API, use an OpenAI-compatible proxy (OpenRouter, LiteLLM, etc.) and keep Provider = OpenAI-compatible.

### Anthropic (Messages API)

- Path: `{base}/v1/messages` (same as the Anthropic SDK). If the URL already ends in `/v1`, only `/messages` is appended.
- Blank API URL → `https://api.anthropic.com/v1/messages`
- MiniMax (documented base): `https://api.minimax.io/anthropic` → `https://api.minimax.io/anthropic/v1/messages`
- Custom proxies are supported
- Auth: `x-api-key` and `Authorization: Bearer` (both sent when a key is set)
- Body: top-level `system`, `messages: [{ role: "user", content }]`, required `max_tokens`
- Response: concatenates `content[]` blocks with `type: "text"` (ignores `thinking` / tool blocks)
- If `stop_reason` is `max_tokens`, the script appends a truncation note — raise **Max output tokens** in Settings

## Settings fields

- **Provider** — switches wire format and validation
- **API URL / Model / API key / Temperature**
- **Max output tokens** — shown for Anthropic (default `4096`)
- **Model context size** — Ledger slice budget (unchanged)

API keys are stored in userscript manager storage (`GM_setValue`). If Tampermonkey cloud sync is enabled, that data may sync with the script.

## Code layout

- Canonical adapters: [`src/lib/providers.js`](../src/lib/providers.js)
- Inlined into the userscript between `// --- provider-helpers:start ---` / `end`
- Re-sync: `node scripts/inline-providers.js`
- Tests: `node test/provider-adapter.test.js`

Rewrite prompts, Ledger, and Refine stay provider-neutral; only the envelope (`callProvider`) changes.
