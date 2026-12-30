import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { defineConfig } from 'vitest/config';
import { writeCatalog } from './scripts/i18n.mjs';

writeCatalog();
export default defineConfig({ test: {
  include: ['test/**/*.test.ts'], environment: 'node', testTimeout: 20000, hookTimeout: 40000,
  // Never the projects and settings of whoever runs the tests.
  env: { PLOTSTUDIO_HOME: mkdtempSync(join(tmpdir(), 'plotstudio-test-')) },
} });
