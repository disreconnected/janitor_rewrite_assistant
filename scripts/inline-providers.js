'use strict';
/**
 * Inline src/lib/providers.js into the userscript between
 * // --- provider-helpers:start --- and // --- provider-helpers:end ---
 *
 * Run: node scripts/inline-providers.js
 */
const fs = require('fs');
const path = require('path');

const userPath = path.join('src', 'janitorai-rewrite-assistant.user.js');
const libPath = path.join('src', 'lib', 'providers.js');
let user = fs.readFileSync(userPath, 'utf8');
const lib = fs.readFileSync(libPath, 'utf8');

const start = lib.indexOf('function createProviderApi');
const end = lib.indexOf('const api = createProviderApi');
if (start < 0 || end < 0) throw new Error('createProviderApi not found in lib');
const createFn = lib.slice(start, end).trim();

const START_MARK = '// --- provider-helpers:start ---';
const END_MARK = '// --- provider-helpers:end ---';

const newBlock =
  '  // Provider adapters — keep identical to src/lib/providers.js (Node tests import that file).\n' +
  '  // Inlined so a single-file Tampermonkey paste works with no @require.\n' +
  '  ' + START_MARK + '\n' +
  createFn.split(/\r?\n/).map((line) => '  ' + line).join('\n') +
  '\n\n' +
  '  const {\n' +
  '    PROVIDER_OPENAI,\n' +
  '    PROVIDER_ANTHROPIC,\n' +
  '    normalizeProvider,\n' +
  '    clampMaxOutputTokens,\n' +
  '    buildEndpoint,\n' +
  '    buildHeaders,\n' +
  '    buildRequestBody,\n' +
  '    parseResponse,\n' +
  '    validateConfig,\n' +
  '    isConfigComplete,\n' +
  '    getProviderMeta,\n' +
  '    ANTHROPIC_DEFAULT_URL,\n' +
  '    DEFAULT_MAX_OUTPUT_TOKENS,\n' +
  '  } = createProviderApi();\n' +
  '  ' + END_MARK;

const startIdx = user.indexOf(START_MARK);
const endIdx = user.indexOf(END_MARK);

if (startIdx >= 0 && endIdx > startIdx) {
  // Replace from the comment block preceding start mark if present, else from start mark line.
  let blockStart = user.lastIndexOf('  // Provider adapters', startIdx);
  if (blockStart < 0) blockStart = user.lastIndexOf('\n', startIdx - 1) + 1;
  const blockEnd = endIdx + END_MARK.length;
  user = user.slice(0, blockStart) + newBlock + user.slice(blockEnd);
} else {
  // Insert after splice-helpers:end
  const spliceEnd = user.indexOf('// --- splice-helpers:end ---');
  if (spliceEnd < 0) {
    console.error('Neither provider markers nor splice-helpers:end found');
    process.exit(1);
  }
  const insertAt = spliceEnd + '// --- splice-helpers:end ---'.length;
  user = user.slice(0, insertAt) + '\n\n' + newBlock + user.slice(insertAt);
}

fs.writeFileSync(userPath, user);
console.log('patched userscript OK');
console.log('has createProviderApi', user.includes('function createProviderApi'));
console.log('has markers', user.includes(START_MARK) && user.includes(END_MARK));
