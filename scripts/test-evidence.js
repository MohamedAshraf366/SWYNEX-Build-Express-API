'use strict';

/**
 * npm run test:evidence
 *
 * Runs the complete node:test suite with the plain-text spec reporter, streams the output to
 * the terminal and saves the exact same output to docs/evidence/test-output.txt (UTF-8).
 * Exits non-zero when any test fails, so the captured file always reflects a genuine run.
 */

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const TESTS_DIR = path.join(PROJECT_ROOT, 'tests');
const OUTPUT_FILE = path.join(PROJECT_ROOT, 'docs', 'evidence', 'test-output.txt');

const testFiles = fs
  .readdirSync(TESTS_DIR)
  .filter((name) => name.endsWith('.test.js'))
  .sort()
  .map((name) => path.join('tests', name));

if (testFiles.length === 0) {
  console.error('[test:evidence] No *.test.js files found in tests/.');
  process.exit(1);
}

const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec', ...testFiles], {
  cwd: PROJECT_ROOT,
  encoding: 'utf8',
  maxBuffer: 32 * 1024 * 1024,
});

const output = `${result.stdout || ''}${result.stderr || ''}`;
fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
fs.writeFileSync(OUTPUT_FILE, output, 'utf8');

if (output) process.stdout.write(output);

const summaryLine = output.split('\n').find((line) => /pass\s+\d+/.test(line)) || '';
console.log(`[test:evidence] Captured ${testFiles.length} test files -> ${path.relative(PROJECT_ROOT, OUTPUT_FILE)}`);
if (summaryLine) console.log(`[test:evidence] ${summaryLine.trim()}`);
if (result.error) console.error(`[test:evidence] ${result.error.message}`);
if (result.status !== 0) process.exitCode = result.status ?? 1;
