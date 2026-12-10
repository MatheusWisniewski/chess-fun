import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '..');

describe('Zero-Trust Firebase & Zero-LLM Invariants', () => {
  it('locks firestore.rules to deny all client writes permanently [S1]', () => {
    const rules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
    expect(rules).toContain('allow write: if false;');
    expect(rules).not.toMatch(/allow\s+write\s*:\s*if\s+(?!false\b)/i);
    expect(rules).toContain('match /invites/{tokenHash}');
    expect(rules).toContain('match /rateLimits/{bucketId}');
  });

  it('pins identical chess.js versions in frontend and Cloud Functions [S10]', () => {
    const rootPkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    const fnPkg = JSON.parse(fs.readFileSync(path.join(root, 'functions/package.json'), 'utf8'));
    expect(rootPkg.dependencies['chess.js']).toBe(fnPkg.dependencies['chess.js']);
    expect(rootPkg.dependencies['chess.js']).not.toMatch(/[\^~]/);
  });

  it('contains generated 2D and 3-layer 2.5D WebP assets for all 3 themes', () => {
    const manifestPath = path.join(root, 'public/assets/pieces/manifest.json');
    expect(fs.existsSync(manifestPath)).toBe(true);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    for (const theme of ['royal-atelier', 'storybook-woodcraft', 'origami-garden']) {
      expect(manifest.themes[theme]).toBeDefined();
      for (const piece of ['k', 'q', 'r', 'b', 'n', 'p']) {
        for (const side of ['w', 'b']) {
          const entry = manifest.themes[theme].pieces[piece][side];
          expect(fs.existsSync(path.join(root, 'public', entry.sprite2d))).toBe(true);
          expect(fs.existsSync(path.join(root, 'public', entry.layers25d.base))).toBe(true);
          expect(fs.existsSync(path.join(root, 'public', entry.layers25d.body))).toBe(true);
          expect(fs.existsSync(path.join(root, 'public', entry.layers25d.crest))).toBe(true);
        }
      }
    }
  });
});
