'use strict';

const path = require('node:path');

const PROJECT_ROOT = path.resolve(__dirname, '..');
const MIN_SECRET_LENGTH = 32;

/**
 * Values that are obviously placeholders and must never be treated as a real secret.
 * The .env.example ships with the first value; the second is a documented local fallback.
 */
const EXAMPLE_PLACEHOLDER = 'replace-with-a-long-random-local-practice-secret';
const DEV_FALLBACK_SECRET = 'swynex-local-practice-only-fallback-secret-not-for-real-use';

const JWT_ISSUER = 'swynex-practice-api';
const JWT_AUDIENCE = 'swynex-practice-client';
const JWT_EXPIRES_PATTERN = /^[1-9]\d*(s|m|h|d)$/;

function parsePort(raw, warnings) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return 4000;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > 65535) {
    throw new Error(`PORT must be an integer between 1 and 65535 (received "${raw}").`);
  }
  if (value < 1024) {
    warnings.push(`PORT ${value} is a privileged port; use a port >= 1024 for local practice.`);
  }
  return value;
}

/**
 * Loads and validates configuration from an environment object.
 * Throws on invalid values so the server fails fast with a clear message.
 */
function loadConfig(env = process.env) {
  const warnings = [];
  const nodeEnv = String(env.NODE_ENV || 'development').trim().toLowerCase();
  const isProduction = nodeEnv === 'production';
  const isTest = nodeEnv === 'test';

  const port = parsePort(env.PORT, warnings);

  const jwtExpiresIn = String(env.JWT_EXPIRES_IN || '1h').trim();
  if (!JWT_EXPIRES_PATTERN.test(jwtExpiresIn)) {
    throw new Error(`JWT_EXPIRES_IN must look like 30m, 1h or 1d (received "${env.JWT_EXPIRES_IN}").`);
  }

  let jwtSecret = typeof env.JWT_SECRET === 'string' ? env.JWT_SECRET.trim() : '';
  const isPlaceholder = jwtSecret === '' || jwtSecret === EXAMPLE_PLACEHOLDER;
  const isWeak = isPlaceholder || jwtSecret.length < MIN_SECRET_LENGTH;

  if (isWeak) {
    if (isProduction) {
      throw new Error(
        `JWT_SECRET must be set to a strong value of at least ${MIN_SECRET_LENGTH} characters when NODE_ENV=production.`
      );
    }
    if (isPlaceholder) {
      jwtSecret = DEV_FALLBACK_SECRET;
      warnings.push(
        'JWT_SECRET is missing or still the .env.example placeholder. Using the built-in LOCAL-PRACTICE-ONLY fallback secret. Never use this fallback outside local practice.'
      );
    } else {
      warnings.push(
        `JWT_SECRET is shorter than ${MIN_SECRET_LENGTH} characters. This is acceptable for local practice only.`
      );
    }
  }

  const dataFileRaw = String(env.DATA_FILE || './data/db.json').trim();
  const dataFile = path.isAbsolute(dataFileRaw) ? dataFileRaw : path.resolve(PROJECT_ROOT, dataFileRaw);
  const csvFile = path.join(PROJECT_ROOT, 'data', 'input', 'practice-data.csv');

  const corsRaw = String(env.CORS_ORIGIN || '*').trim();
  const corsOrigin =
    corsRaw === '*'
      ? '*'
      : corsRaw
          .split(',')
          .map((origin) => origin.trim())
          .filter(Boolean);

  return {
    nodeEnv,
    isProduction,
    isTest,
    port,
    jwtSecret,
    jwtExpiresIn,
    jwtIssuer: JWT_ISSUER,
    jwtAudience: JWT_AUDIENCE,
    dataFile,
    csvFile,
    corsOrigin,
    logRequests: nodeEnv !== 'test' && String(env.LOG_REQUESTS || 'true').toLowerCase() !== 'false',
    warnings,
  };
}

module.exports = {
  loadConfig,
  PROJECT_ROOT,
  MIN_SECRET_LENGTH,
  EXAMPLE_PLACEHOLDER,
  DEV_FALLBACK_SECRET,
};
