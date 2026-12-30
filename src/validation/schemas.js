'use strict';

/**
 * Field rules shared by routes. Keep this file and the README "Validation rules" table in sync.
 */

const LISTING_ID_PATTERN = /^LISTING-\d{4}$/;
const BOOKING_ID_PATTERN = /^BOOKING-\d{4}$/;
const USER_ID_PATTERN = /^USR-\d{4}$/;

const SERVICE_STATUSES = ['open', 'pending', 'closed'];
const BOOKING_STATUSES = ['pending', 'confirmed', 'rejected', 'cancelled', 'completed'];
const BOOKING_TERMINAL_STATUSES = ['rejected', 'cancelled', 'completed'];
const ACTIVE_BOOKING_STATUSES = ['pending', 'confirmed'];
const ROLES = ['customer', 'provider', 'admin'];
const SELF_REGISTER_ROLES = ['customer', 'provider'];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROVIDER_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 .&'-]*$/;
const NO_CONTROL_CHARS_PATTERN = /^[^\u0000-\u001F\u007F]+$/;

const LISTING_ID_PATTERN_MESSAGE = 'listing_id must match LISTING-0000 (the prefix LISTING- followed by four digits).';
const BOOKING_ID_PATTERN_MESSAGE = 'booking_id must match BOOKING-0000 (the prefix BOOKING- followed by four digits).';
const USER_ID_PATTERN_MESSAGE = 'user_id must match USR-0000 (the prefix USR- followed by four digits).';
const PROVIDER_NAME_PATTERN_MESSAGE =
  "must be 2-80 characters using only letters, numbers, spaces and . & ' - (starting with a letter or number).";

function providerRule(required) {
  return {
    type: 'string',
    required,
    min: 2,
    max: 80,
    pattern: PROVIDER_NAME_PATTERN,
    patternMessage: `provider ${PROVIDER_NAME_PATTERN_MESSAGE}`,
  };
}

const passwordRule = {
  type: 'string',
  required: true,
  trim: false,
  min: 8,
  max: 72,
  pattern: /^(?=.*[A-Za-z])(?=.*\d).*$/,
  patternMessage: 'password must include at least one letter and one number.',
};

const pageRule = { type: 'number', required: false, integer: true, min: 1, max: 100000 };
const limitRule = { type: 'number', required: false, integer: true, min: 1, max: 50 };

const schemas = {
  register: {
    name: {
      type: 'string',
      required: true,
      min: 2,
      max: 80,
      pattern: NO_CONTROL_CHARS_PATTERN,
      patternMessage: 'name must not contain control characters.',
    },
    email: {
      type: 'string',
      required: true,
      min: 6,
      max: 254,
      lowercase: true,
      pattern: EMAIL_PATTERN,
      patternMessage: 'email must be a valid email address.',
    },
    password: passwordRule,
    role: {
      type: 'enum',
      required: true,
      values: SELF_REGISTER_ROLES,
      enumMessage: 'role must be one of: customer, provider (admin accounts cannot be self-registered).',
    },
    provider_name: {
      type: 'string',
      required: false,
      min: 2,
      max: 80,
      pattern: PROVIDER_NAME_PATTERN,
      patternMessage: `provider_name ${PROVIDER_NAME_PATTERN_MESSAGE}`,
    },
  },

  login: {
    email: { type: 'string', required: true, min: 3, max: 254, lowercase: true },
    password: { type: 'string', required: true, trim: false, min: 1, max: 200 },
  },

  createService: {
    listing_id: {
      type: 'string',
      required: false,
      pattern: LISTING_ID_PATTERN,
      patternMessage: LISTING_ID_PATTERN_MESSAGE,
    },
    provider: providerRule(true),
    category: {
      type: 'string',
      required: true,
      min: 2,
      max: 50,
      pattern: NO_CONTROL_CHARS_PATTERN,
      patternMessage: 'category must not contain control characters.',
    },
    price: { type: 'number', required: true, min: 1, max: 10000, maxDecimals: 2 },
    status: { type: 'enum', required: true, values: SERVICE_STATUSES },
  },

  updateService: {
    provider: providerRule(false),
    category: {
      type: 'string',
      required: false,
      min: 2,
      max: 50,
      pattern: NO_CONTROL_CHARS_PATTERN,
      patternMessage: 'category must not contain control characters.',
    },
    price: { type: 'number', required: false, min: 1, max: 10000, maxDecimals: 2 },
    status: { type: 'enum', required: false, values: SERVICE_STATUSES },
  },

  createBooking: {
    listing_id: {
      type: 'string',
      required: true,
      pattern: LISTING_ID_PATTERN,
      patternMessage: LISTING_ID_PATTERN_MESSAGE,
    },
    note: {
      type: 'string',
      required: false,
      min: 1,
      max: 500,
      pattern: NO_CONTROL_CHARS_PATTERN,
      patternMessage: 'note must not contain control characters.',
    },
  },

  updateBooking: {
    status: { type: 'enum', required: true, values: BOOKING_STATUSES },
  },

  updateUser: {
    name: {
      type: 'string',
      required: false,
      min: 2,
      max: 80,
      pattern: NO_CONTROL_CHARS_PATTERN,
      patternMessage: 'name must not contain control characters.',
    },
    password: { ...passwordRule, required: false },
    role: { type: 'enum', required: false, values: ROLES },
    provider_name: {
      type: 'string',
      required: false,
      min: 2,
      max: 80,
      pattern: PROVIDER_NAME_PATTERN,
      patternMessage: `provider_name ${PROVIDER_NAME_PATTERN_MESSAGE}`,
    },
  },

  listServicesQuery: {
    category: {
      type: 'string',
      required: false,
      min: 2,
      max: 50,
      pattern: NO_CONTROL_CHARS_PATTERN,
      patternMessage: 'category must not contain control characters.',
    },
    status: { type: 'enum', required: false, values: SERVICE_STATUSES },
    provider: providerRule(false),
    page: pageRule,
    limit: limitRule,
  },

  listBookingsQuery: {
    status: { type: 'enum', required: false, values: BOOKING_STATUSES },
    listing_id: {
      type: 'string',
      required: false,
      pattern: LISTING_ID_PATTERN,
      patternMessage: LISTING_ID_PATTERN_MESSAGE,
    },
    page: pageRule,
    limit: limitRule,
  },

  listUsersQuery: {
    role: { type: 'enum', required: false, values: ROLES },
    page: pageRule,
    limit: limitRule,
  },
};

module.exports = {
  schemas,
  LISTING_ID_PATTERN,
  BOOKING_ID_PATTERN,
  USER_ID_PATTERN,
  LISTING_ID_PATTERN_MESSAGE,
  BOOKING_ID_PATTERN_MESSAGE,
  USER_ID_PATTERN_MESSAGE,
  SERVICE_STATUSES,
  BOOKING_STATUSES,
  BOOKING_TERMINAL_STATUSES,
  ACTIVE_BOOKING_STATUSES,
  ROLES,
  SELF_REGISTER_ROLES,
};
