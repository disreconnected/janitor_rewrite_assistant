'use strict';

/**
 * Provider adapters for JanitorAI Rewrite Assistant.
 * Shared by the userscript (inlined) and Node harness (require).
 *
 * Supports:
 *   - openai-compatible  → OpenAI Chat Completions (/chat/completions)
 *   - anthropic          → Anthropic Messages API (/messages)
 */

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

const api = createProviderApi();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = api;
}
if (typeof globalThis !== 'undefined') {
  globalThis.__JARW_PROVIDERS__ = api;
}
