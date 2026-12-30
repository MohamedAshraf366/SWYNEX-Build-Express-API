'use strict';

const { validateInput } = require('../validation/validator');
const { ApiError } = require('../lib/errors');

/**
 * Rejects requests that do not declare a JSON body. Runs before body validation so that
 * missing/incorrect Content-Type produces a precise 415 instead of a confusing field error.
 */
function requireJsonBody(req, res, next) {
  const header = req.headers['content-type'] || '';
  const mediaType = header.split(';')[0].trim().toLowerCase();
  if (mediaType !== 'application/json') {
    return next(
      new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json for requests with a body.')
    );
  }
  return next();
}

/** Validates req.body against a schema; valid values are exposed as req.validated.body. */
function validateBody(schema, options = {}) {
  return function validateRequestBody(req, res, next) {
    const { errors, value } = validateInput(req.body, schema, { ...options, subject: 'Request body' });
    if (errors.length > 0) return next(ApiError.validation(errors));
    req.validated = { ...(req.validated || {}), body: value };
    return next();
  };
}

/** Validates req.query against a schema with numeric coercion (query strings are always text). */
function validateQuery(schema) {
  return function validateRequestQuery(req, res, next) {
    const { errors, value } = validateInput(req.query, schema, {
      coerce: true,
      subject: 'Query string',
    });
    if (errors.length > 0) {
      const isUnknown = (e) => e.message.startsWith('Unknown field');
      const hasOnlyUnknown = errors.every(isUnknown);
      const message = hasOnlyUnknown ? 'Unknown query parameter(s) supplied.' : 'Query parameter validation failed.';
      return next(ApiError.validation(errors, message));
    }
    req.validated = { ...(req.validated || {}), query: value };
    return next();
  };
}

module.exports = { requireJsonBody, validateBody, validateQuery };
