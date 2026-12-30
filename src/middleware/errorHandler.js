'use strict';

const { ApiError } = require('../lib/errors');

const PAYLOAD_TOO_LARGE_MESSAGE = 'Request body is too large. The maximum size is 100kb.';
const UNSUPPORTED_TYPE_MESSAGE =
  'Unsupported content type or charset. Send UTF-8 JSON with Content-Type: application/json.';

/** Any unmatched route or method falls through to here and becomes a JSON 404. */
function notFoundHandler(req, res, next) {
  next(ApiError.notFound(`Route ${req.method} ${req.path} was not found.`));
}

/**
 * Central error handler: every error leaves the API in the same JSON envelope:
 * { error: { code, message, details? }, request_id }
 */
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  let status = 500;
  let code = 'INTERNAL_ERROR';
  let message = 'An unexpected error occurred.';
  let details;

  if (err instanceof ApiError) {
    status = err.status;
    code = err.code;
    message = err.message;
    details = err.details;
  } else if (err && err.type === 'entity.parse.failed') {
    status = 400;
    code = 'INVALID_JSON';
    message = 'Request body contains malformed JSON.';
  } else if (err && err.type === 'entity.too.large') {
    status = 413;
    code = 'PAYLOAD_TOO_LARGE';
    message = PAYLOAD_TOO_LARGE_MESSAGE;
  } else if (err && [400, 413, 415].includes(err.status)) {
    status = err.status;
    if (status === 415) {
      code = 'UNSUPPORTED_MEDIA_TYPE';
      message = UNSUPPORTED_TYPE_MESSAGE;
    } else if (status === 413) {
      code = 'PAYLOAD_TOO_LARGE';
      message = PAYLOAD_TOO_LARGE_MESSAGE;
    } else {
      code = 'BAD_REQUEST';
      message = 'The request could not be processed.';
    }
  } else {
    // Unexpected failure: log for the developer, never leak internals to the client.
    console.error(`[error] request_id=${req.id} ${err && err.stack ? err.stack : err}`);
  }

  if (status === 401) res.set('WWW-Authenticate', 'Bearer');

  const body = { error: { code, message }, request_id: req.id };
  if (details !== undefined) body.error.details = details;
  return res.status(status).json(body);
}

module.exports = { notFoundHandler, errorHandler };
