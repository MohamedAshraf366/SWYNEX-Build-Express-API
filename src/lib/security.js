'use strict';

const crypto = require('node:crypto');
const jwt = require('jsonwebtoken');

const SCRYPT_KEY_LENGTH = 64;
// Fixed salt used only to spend comparable time when an email is unknown (reduces timing signal).
const DUMMY_SALT = 'swynex-practice-dummy-salt-not-a-secret';

/**
 * Hashes a password with scrypt and a fresh random salt.
 * Passwords and hashes are only ever stored in the local JSON datastore, never returned by the API.
 */
function hashPassword(password) {
  const password_salt = crypto.randomBytes(16).toString('hex');
  const password_hash = crypto.scryptSync(password, password_salt, SCRYPT_KEY_LENGTH).toString('hex');
  return { password_salt, password_hash };
}

function verifyPassword(password, passwordSalt, expectedHashHex) {
  const actual = crypto.scryptSync(password, passwordSalt, SCRYPT_KEY_LENGTH);
  const expected = Buffer.from(expectedHashHex, 'hex');
  if (actual.length !== expected.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

/** Burns similar CPU time when the supplied email does not match any account. */
function burnPasswordCheck(password) {
  crypto.scryptSync(password, DUMMY_SALT, SCRYPT_KEY_LENGTH);
}

function signAccessToken(user, config) {
  return jwt.sign({}, config.jwtSecret, {
    algorithm: 'HS256',
    subject: user.user_id,
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
    expiresIn: config.jwtExpiresIn,
  });
}

function verifyAccessToken(token, config) {
  return jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    issuer: config.jwtIssuer,
    audience: config.jwtAudience,
  });
}

module.exports = { hashPassword, verifyPassword, burnPasswordCheck, signAccessToken, verifyAccessToken };
