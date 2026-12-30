'use strict';

const crypto = require('node:crypto');

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,64}$/;

/**
 * Assigns a request id (echoing a safe incoming X-Request-Id when supplied), sets the
 * X-Request-Id response header and writes one concise access-log line per request.
 * Bodies and Authorization headers are never logged.
 */
function createRequestContext({ logRequests = true, logger = console } = {}) {
  return function requestContext(req, res, next) {
    const incoming = req.get('x-request-id');
    req.id = incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : crypto.randomUUID();
    res.set('X-Request-Id', req.id);

    if (logRequests) {
      const startedAt = process.hrtime.bigint();
      res.on('finish', () => {
        const durationMs = Number(process.hrtime.bigint() - startedAt) / 1e6;
        logger.log(
          `[${new Date().toISOString()}] ${req.method} ${req.originalUrl} -> ${res.statusCode} (${durationMs.toFixed(1)}ms) request_id=${req.id}`
        );
      });
    }
    next();
  };
}

module.exports = { createRequestContext };
