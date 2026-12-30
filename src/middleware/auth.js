'use strict';

const { ApiError } = require('../lib/errors');
const { verifyAccessToken } = require('../lib/security');

const BEARER_PREFIX = 'bearer';

/**
 * Requires `Authorization: Bearer <token>`.
 * The token signature/issuer/audience/expiry are verified and the user is reloaded from the
 * datastore on every request, so deleted users and changed roles take effect immediately.
 * The database role is authoritative; nothing in the token is trusted for authorization.
 */
function createAuthenticate({ store, config }) {
  return function authenticate(req, res, next) {
    const header = req.get('authorization');
    if (!header) {
      return next(
        ApiError.unauthorized('AUTH_REQUIRED', "Authentication required. Send an 'Authorization: Bearer <token>' header.")
      );
    }
    const parts = header.trim().split(/\s+/);
    if (parts.length !== 2 || parts[0].toLowerCase() !== BEARER_PREFIX || !parts[1]) {
      return next(
        ApiError.unauthorized('AUTH_REQUIRED', "Authorization header must use the format 'Bearer <token>'.")
      );
    }

    let payload;
    try {
      payload = verifyAccessToken(parts[1], config);
    } catch (error) {
      return next(ApiError.unauthorized('INVALID_TOKEN', 'Access token is invalid or has expired.'));
    }

    const user = store.data.users.find((candidate) => candidate.user_id === payload.sub);
    if (!user) {
      return next(ApiError.unauthorized('INVALID_TOKEN', 'Access token is invalid or has expired.'));
    }

    req.user = user;
    return next();
  };
}

/**
 * Allows only the listed roles. Must run after `authenticate`.
 */
function authorize(...roles) {
  return function authorizeRoles(req, res, next) {
    if (!req.user) {
      return next(ApiError.unauthorized('AUTH_REQUIRED', 'Authentication is required.'));
    }
    if (!roles.includes(req.user.role)) {
      return next(
        ApiError.forbidden(`This action requires one of the following roles: ${roles.join(', ')}.`)
      );
    }
    return next();
  };
}

module.exports = { createAuthenticate, authorize };
