#!/usr/bin/env node
/**
 * Provider adapter harness for OpenAI-compatible + Anthropic Messages API.
 * Run: node test/provider-adapter.test.js
 */

'use strict';

const fs = require('fs');
const path = require('path');
const {
  PROVIDER_OPENAI,
  PROVIDER_ANTHROPIC,
  ANTHROPIC_VERSION,
  ANTHROPIC_DEFAULT_URL,
  normalizeProvider,
  clampMaxOutputTokens,
  buildEndpoint,
  buildHeaders,
  buildRequestBody,
  parseResponse,
  validateConfig,
  isConfigComplete,
  getProviderMeta,
} = require('../src/lib/providers.js');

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

console.log('\n1. normalizeProvider / clamp');
{
  assert('default openai', normalizeProvider(undefined) === PROVIDER_OPENAI);
  assert('legacy blank openai', normalizeProvider('') === PROVIDER_OPENAI);
  assert('anthropic id', normalizeProvider('anthropic') === PROVIDER_ANTHROPIC);
  assert('clamp default', clampMaxOutputTokens(undefined) === 4096);
  assert('clamp low', clampMaxOutputTokens(10) === 256);
  assert('clamp high', clampMaxOutputTokens(999999) === 128000);
}

console.log('\n2. buildEndpoint');
{
  assert(
    'openai /v1',
    buildEndpoint(PROVIDER_OPENAI, 'http://127.0.0.1:11434/v1') ===
      'http://127.0.0.1:11434/v1/chat/completions'
  );
  assert(
    'openai strips completions',
    buildEndpoint(PROVIDER_OPENAI, 'http://host/v1/chat/completions') ===
      'http://host/v1/chat/completions'
  );
  assert(
    'openai empty null',
    buildEndpoint(PROVIDER_OPENAI, '') === null
  );
  assert(
    'anthropic default when blank',
    buildEndpoint(PROVIDER_ANTHROPIC, '') === ANTHROPIC_DEFAULT_URL + '/messages'
  );
  assert(
    'anthropic v1',
    buildEndpoint(PROVIDER_ANTHROPIC, 'https://api.anthropic.com/v1') ===
      'https://api.anthropic.com/v1/messages'
  );
  assert(
    'anthropic root adds v1',
    buildEndpoint(PROVIDER_ANTHROPIC, 'https://api.anthropic.com') ===
      'https://api.anthropic.com/v1/messages'
  );
  assert(
    'anthropic strips messages',
    buildEndpoint(PROVIDER_ANTHROPIC, 'https://proxy.example/v1/messages') ===
      'https://proxy.example/v1/messages'
  );
  assert(
    'minimax anthropic base',
    buildEndpoint(PROVIDER_ANTHROPIC, 'https://api.minimax.io/anthropic') ===
      'https://api.minimax.io/anthropic/v1/messages'
  );
  assert(
    'minimax anthropic v1',
    buildEndpoint(PROVIDER_ANTHROPIC, 'https://api.minimax.io/anthropic/v1') ===
      'https://api.minimax.io/anthropic/v1/messages'
  );
}

console.log('\n3. buildHeaders');
{
  const oai = buildHeaders(PROVIDER_OPENAI, 'sk-test');
  assert('openai bearer', oai.Authorization === 'Bearer sk-test');
  assert('openai no version', oai['anthropic-version'] === undefined);

  const oaiNo = buildHeaders(PROVIDER_OPENAI, '');
  assert('openai optional key', oaiNo.Authorization === undefined);

  const ant = buildHeaders(PROVIDER_ANTHROPIC, 'ant-key');
  assert('anthropic x-api-key', ant['x-api-key'] === 'ant-key');
  assert('anthropic version', ant['anthropic-version'] === ANTHROPIC_VERSION);
  assert('anthropic also bearer', ant.Authorization === 'Bearer ant-key');
}

console.log('\n4. buildRequestBody');
{
  const oai = buildRequestBody({
    provider: PROVIDER_OPENAI,
    model: 'llama',
    system: 'SYS',
    user: 'USER',
    temperature: 0.5,
  });
  assert('openai has system message', oai.messages[0].role === 'system' && oai.messages[0].content === 'SYS');
  assert('openai has user message', oai.messages[1].role === 'user');
  assert('openai stream false', oai.stream === false);
  assert('openai no max_tokens', oai.max_tokens === undefined);

  const ant = buildRequestBody({
    provider: PROVIDER_ANTHROPIC,
    model: 'claude',
    system: 'SYS',
    user: 'USER',
    temperature: 0.5,
    maxOutputTokens: 2048,
  });
  assert('anthropic top-level system', ant.system === 'SYS');
  assert('anthropic user only in messages', ant.messages.length === 1 && ant.messages[0].role === 'user');
  assert('anthropic max_tokens', ant.max_tokens === 2048);
  assert('anthropic no stream field', ant.stream === undefined);
}

console.log('\n5. parseResponse OpenAI');
{
  const ok = parseResponse(PROVIDER_OPENAI, {
    choices: [{ message: { content: ' hello ' } }],
  }, 200);
  assert('openai success', ok.ok && ok.text === ' hello ');

  const empty = parseResponse(PROVIDER_OPENAI, {
    choices: [{ message: { content: '  ' } }],
  }, 200);
  assert('openai empty', !empty.ok && /Empty/.test(empty.error));

  const err = parseResponse(PROVIDER_OPENAI, {
    error: { message: 'bad key' },
  }, 401);
  assert('openai error', !err.ok && err.error === 'bad key');
}

console.log('\n6. parseResponse Anthropic');
{
  const ok = parseResponse(PROVIDER_ANTHROPIC, {
    content: [{ type: 'text', text: 'one' }],
    stop_reason: 'end_turn',
  }, 200);
  assert('anthropic success', ok.ok && ok.text === 'one' && !ok.truncated);

  const multi = parseResponse(PROVIDER_ANTHROPIC, {
    content: [
      { type: 'text', text: 'a' },
      { type: 'tool_use', id: 'x' },
      { type: 'text', text: 'b' },
    ],
    stop_reason: 'end_turn',
  }, 200);
  assert('anthropic multi-block', multi.ok && multi.text === 'ab');

  const trunc = parseResponse(PROVIDER_ANTHROPIC, {
    content: [{ type: 'text', text: 'cut' }],
    stop_reason: 'max_tokens',
  }, 200);
  assert('anthropic truncated', trunc.ok && trunc.truncated === true && trunc.text === 'cut');

  const err = parseResponse(PROVIDER_ANTHROPIC, {
    type: 'error',
    error: { type: 'authentication_error', message: 'invalid x-api-key' },
  }, 401);
  assert('anthropic error shape', !err.ok && /invalid x-api-key/.test(err.error));

  const empty = parseResponse(PROVIDER_ANTHROPIC, {
    content: [],
    stop_reason: 'end_turn',
  }, 200);
  assert('anthropic empty', !empty.ok && /Empty/.test(empty.error));
}

console.log('\n7. validateConfig');
{
  assert(
    'openai complete',
    validateConfig({ apiProvider: PROVIDER_OPENAI, apiUrl: 'http://x/v1', apiModel: 'm' }) === null
  );
  assert(
    'openai missing url',
    !!validateConfig({ apiProvider: PROVIDER_OPENAI, apiUrl: '', apiModel: 'm' })
  );
  assert(
    'legacy no provider = openai',
    isConfigComplete({ apiUrl: 'http://x/v1', apiModel: 'm' }) === true
  );
  assert(
    'anthropic needs key',
    !!validateConfig({ apiProvider: PROVIDER_ANTHROPIC, apiUrl: '', apiModel: 'claude', apiKey: '' })
  );
  assert(
    'anthropic blank url ok with key',
    validateConfig({
      apiProvider: PROVIDER_ANTHROPIC,
      apiUrl: '',
      apiModel: 'claude',
      apiKey: 'k',
    }) === null
  );
}

console.log('\n8. getProviderMeta');
{
  assert('openai meta', getProviderMeta(PROVIDER_OPENAI).id === PROVIDER_OPENAI);
  assert('anthropic meta key required', getProviderMeta(PROVIDER_ANTHROPIC).keyRequired === true);
}

console.log('\n9. Userscript embeds provider helpers');
{
  const userSrc = fs.readFileSync(
    path.join(__dirname, '../src/janitorai-rewrite-assistant.user.js'),
    'utf8'
  );
  assert(
    'no @require providers.js',
    !/@require\s+\S*providers\.js/.test(userSrc),
    'still has @require for providers.js'
  );
  assert(
    'embeds createProviderApi',
    userSrc.includes('function createProviderApi'),
    'missing createProviderApi — run scripts/inline-providers.js'
  );
  assert(
    'has provider-helpers markers',
    userSrc.includes('// --- provider-helpers:start ---') &&
      userSrc.includes('// --- provider-helpers:end ---'),
    'missing markers'
  );
  assert(
    'has apiProvider in defaults',
    /apiProvider:\s*'openai-compatible'/.test(userSrc),
    'missing apiProvider default'
  );
}

console.log('\n' + passed + ' passed, ' + failed + ' failed\n');
process.exit(failed ? 1 : 0);
