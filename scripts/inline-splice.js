'use strict';
const fs = require('fs');
const path = require('path');

const userPath = path.join('src', 'janitorai-rewrite-assistant.user.js');
const libPath = path.join('src', 'lib', 'splice.js');
let user = fs.readFileSync(userPath, 'utf8');
const lib = fs.readFileSync(libPath, 'utf8');

const start = lib.indexOf('function createSpliceApi');
const end = lib.indexOf('const api = createSpliceApi');
if (start < 0 || end < 0) throw new Error('createSpliceApi not found in lib');
const createFn = lib.slice(start, end).trim();

user = user.replace(
  /\r?\n\/\/ @require\s+https:\/\/raw\.githubusercontent\.com\/disreconnected\/janitor_rewrite_assistant\/main\/src\/lib\/splice\.js\r?\n/,
  '\n'
);

user = user.replace(
  /shared src\/lib\/splice\.js via @require;/,
  'splice helpers inlined (canonical copy in src/lib/splice.js for tests);'
);

const oldRe = /  \/\/ Shared splice helpers \(src\/lib\/splice\.js via @require\)\.[\s\S]*?  const \{ spliceIntoSource \} = spliceApi;/;

const newBlock =
  '  // Splice helpers — keep identical to src/lib/splice.js (Node tests import that file).\n' +
  '  // Inlined so a single-file Tampermonkey paste works with no @require.\n' +
  '  // --- splice-helpers:start ---\n' +
  createFn.split(/\r?\n/).map((line) => '  ' + line).join('\n') +
  '\n\n' +
  '  const {\n' +
  '    spliceIntoSource,\n' +
  '    findUniqueSubstring,\n' +
  '    buildRenderedMap,\n' +
  '    findViaRenderedMap,\n' +
  '    expandOrphanMarkers,\n' +
  '  } = createSpliceApi();\n' +
  '  // --- splice-helpers:end ---';

if (!oldRe.test(user)) {
  console.error('OLD BLOCK NOT FOUND');
  const idx = user.indexOf('Shared splice helpers');
  console.log('nearby:', JSON.stringify(user.slice(Math.max(0, idx - 20), idx + 400)));
  process.exit(1);
}

user = user.replace(oldRe, newBlock);

user = user.replace(
  /\/\/ Splice helpers — provided by src\/lib\/splice\.js \(@require → __JARW_SPLICE__\)/,
  '// Splice helpers defined above (createSpliceApi); sleep / React write below'
);

fs.writeFileSync(userPath, user);
console.log('patched userscript OK');
console.log('has createSpliceApi', user.includes('function createSpliceApi'));
console.log('has @require', /@require/.test(user));
console.log('early return check', user.includes('splice helpers failed to load'));
