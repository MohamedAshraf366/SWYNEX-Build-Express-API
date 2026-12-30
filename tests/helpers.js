'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const { loadConfig } = require('../src/config');
const { createStore } = require('../src/data/store');
const { createApp } = require('../src/app');
const { PRACTICE_PASSWORD } = require('../src/data/seed');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const CSV_FILE = path.join(PROJECT_ROOT, 'data', 'input', 'practice-data.csv');

// Ephemeral per-process test secret. It is not used anywhere outside the test run.
const TEST_JWT_SECRET = 'test-only-secret-0123456789abcdef0123456789abcdef';

const ACCOUNTS = Object.freeze({
  admin: 'admin@example.test',
  providerA: 'provider.a@example.test',
  providerB: 'provider.b@example.test',
  providerC: 'provider.c@example.test',
  customerOne: 'customer.one@example.test',
  customerTwo: 'customer.two@example.test',
});

const silentLogger = { log() {}, warn() {}, error() {} };

/**
 * Boots an isolated API instance against a temporary seeded datastore on an ephemeral port.
 * Real HTTP requests are sent with the built-in fetch, so tests exercise the full stack
 * (routing, JSON parsing, auth middleware, validation, controllers, persistence).
 */
async function startTestServer({ dataDir } = {}) {
  const createdDir = !dataDir;
  const dir = dataDir || fs.mkdtempSync(path.join(os.tmpdir(), 'swynex-api-test-'));
  const dbFile = path.join(dir, 'db.json');

  const config = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: TEST_JWT_SECRET,
    JWT_EXPIRES_IN: '1h',
    DATA_FILE: dbFile,
  });

  const store = createStore({ file: dbFile, csvFile: CSV_FILE });
  store.init({ autoSeed: true });

  const app = createApp({ config, store, logger: silentLogger });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  async function request(method, urlPath, options = {}) {
    const { token, body, headers = {}, rawBody, contentType } = options;
    const finalHeaders = { ...headers };
    let payload;
    if (rawBody !== undefined) {
      payload = rawBody;
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      const hasContentType = Object.keys(finalHeaders).some((key) => key.toLowerCase() === 'content-type');
      if (!hasContentType) finalHeaders['Content-Type'] = 'application/json';
    }
    if (contentType !== undefined) finalHeaders['Content-Type'] = contentType;
    if (token) finalHeaders.Authorization = `Bearer ${token}`;

    const response = await fetch(`${baseUrl}${urlPath}`, { method, headers: finalHeaders, body: payload });
    const text = await response.text();
    let json = null;
    if (text) {
      try {
        json = JSON.parse(text);
      } catch {
        json = null;
      }
    }
    return { status: response.status, headers: response.headers, body: json, text };
  }

  async function login(email, password = PRACTICE_PASSWORD) {
    const response = await request('POST', '/api/v1/auth/login', { body: { email, password } });
    assert.equal(
      response.status,
      200,
      `Expected login to succeed for ${email}, received ${response.status}: ${response.text}`
    );
    return response.body.data.token;
  }

  async function tokens() {
    const result = {};
    for (const [key, email] of Object.entries(ACCOUNTS)) {
      // Sequential on purpose: scrypt verification is intentionally CPU-bound.
      // eslint-disable-next-line no-await-in-loop
      result[key] = await login(email);
    }
    return result;
  }

  async function close() {
    await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
    if (createdDir) fs.rmSync(dir, { recursive: true, force: true });
  }

  return { baseUrl, request, login, tokens, close, store, config, dir, dbFile };
}

/** Returns the `field` values from a VALIDATION_ERROR details array. */
function errorFields(response) {
  return (response.body.error.details || []).map((detail) => detail.field);
}

/** Returns the first detail message for a given field from a VALIDATION_ERROR response. */
function errorMessageFor(response, field) {
  const detail = (response.body.error.details || []).find((item) => item.field === field);
  return detail ? detail.message : undefined;
}

module.exports = {
  startTestServer,
  ACCOUNTS,
  CSV_FILE,
  PROJECT_ROOT,
  TEST_JWT_SECRET,
  PRACTICE_PASSWORD,
  silentLogger,
  errorFields,
  errorMessageFor,
};
