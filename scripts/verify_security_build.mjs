#!/usr/bin/env node
/**
 * CI security verification script [S1, S7, S10, No-LLM Guard]:
 * 1. Verifies pinned chess.js version parity between root package.json and functions/package.json.
 * 2. Verifies firestore.rules denies all client writes.
 * 3. Verifies zero LLM / OpenAI / Anthropic / Gemini API references or auth-bypass flags in src/ & dist/.
 */

import fs from 'node:fs';
import path from 'node:path';

const rootDir = path.resolve(import.meta.dirname, '..');

function fail(msg) {
  console.error(`SECURITY CHECK FAILED: ${msg}`);
  process.exit(1);
}

// 1. Pinned chess.js parity check [S10]
const rootPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const fnPkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'functions/package.json'), 'utf8'));
if (rootPkg.dependencies['chess.js'] !== fnPkg.dependencies['chess.js']) {
  fail(
    `chess.js version mismatch: root=${rootPkg.dependencies['chess.js']} vs functions=${fnPkg.dependencies['chess.js']}`
  );
}
if (/[\^~]/.test(rootPkg.dependencies['chess.js'])) {
  fail(`chess.js must be pinned to an exact version, got ${rootPkg.dependencies['chess.js']}`);
}

// 2. Firestore Rules deny-all client write check [S1]
const rules = fs.readFileSync(path.join(rootDir, 'firestore.rules'), 'utf8');
if (/allow\s+write\s*:\s*if\s+(?!false\b)/i.test(rules)) {
  fail('firestore.rules contains a non-false write rule!');
}
if (!rules.includes('allow write: if false;')) {
  fail('firestore.rules must explicitly contain "allow write: if false;"');
}

// 3. Scan source dirs for all forbidden patterns, and dist/ for bypass flags & external LLM APIs
const sourceOnlyPatterns = [
  { name: 'dangerouslySetInnerHTML', re: /dangerouslySetInnerHTML/ },
];

const bundleAndSourcePatterns = [
  { name: 'auth-bypass query param', re: /\?demo=1|bypassAuth|ALLOW_CLIENT_WRITE/i },
  { name: 'external LLM SDK/API', re: /openai\.com|anthropic\.com|generativelanguage\.googleapis\.com/i },
];

function scanDir(dir, patterns, excludeThirdParty = false) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      scanDir(full, patterns, excludeThirdParty);
    } else if (/\.(ts|tsx|js|mjs|css|html)$/.test(entry.name)) {
      if (excludeThirdParty && /^firebase-.*\.js$/.test(entry.name)) continue;
      const content = fs.readFileSync(full, 'utf8');
      for (const p of patterns) {
        if (p.re.test(content)) {
          fail(`Forbidden pattern (${p.name}) found in ${path.relative(rootDir, full)}`);
        }
      }
    }
  }
}

const allSourcePatterns = [...sourceOnlyPatterns, ...bundleAndSourcePatterns];
scanDir(path.join(rootDir, 'src'), allSourcePatterns);
scanDir(path.join(rootDir, 'shared'), allSourcePatterns);
scanDir(path.join(rootDir, 'functions/src'), allSourcePatterns);
scanDir(path.join(rootDir, 'dist'), bundleAndSourcePatterns, true);

console.log('All security & parity checks passed!');
