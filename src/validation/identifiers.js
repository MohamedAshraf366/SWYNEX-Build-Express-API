'use strict';

const {
  LISTING_ID_PATTERN,
  BOOKING_ID_PATTERN,
  USER_ID_PATTERN,
  LISTING_ID_PATTERN_MESSAGE,
  BOOKING_ID_PATTERN_MESSAGE,
  USER_ID_PATTERN_MESSAGE,
} = require('./schemas');
const { ApiError } = require('../lib/errors');

const ID_RULES = {
  listing: { field: 'listing_id', pattern: LISTING_ID_PATTERN, message: LISTING_ID_PATTERN_MESSAGE },
  booking: { field: 'booking_id', pattern: BOOKING_ID_PATTERN, message: BOOKING_ID_PATTERN_MESSAGE },
  user: { field: 'user_id', pattern: USER_ID_PATTERN, message: USER_ID_PATTERN_MESSAGE },
};

/**
 * Malformed path identifiers are a client input error -> 400 VALIDATION_ERROR.
 * Well-formed identifiers that do not exist are handled later as 404 NOT_FOUND.
 */
function assertPathId(value, kind) {
  const rule = ID_RULES[kind];
  if (!rule) throw new Error(`Unknown identifier kind: ${kind}`);
  if (typeof value !== 'string' || !rule.pattern.test(value)) {
    throw ApiError.validation([{ field: rule.field, message: rule.message }]);
  }
}

module.exports = { assertPathId, ID_RULES };
