'use strict';

/**
 * npm run evidence
 *
 * Boots the API on an ephemeral loopback port against a throw-away datastore seeded from
 * data/input/practice-data.csv, sends a scripted series of real HTTP requests covering the
 * validation and access-control cases (T01..T44) and writes a readable request/response log to
 * docs/evidence/request-response-log.txt.
 *
 * Every case asserts its own expected outcome; the script exits with code 1 if any check fails,
 * so the log can only be produced from genuinely observed responses.
 * The local data/db.json and any .env values are intentionally not used here.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { STATUS_CODES } = require('node:http');
const { loadConfig, PROJECT_ROOT } = require('../src/config');
const { createStore } = require('../src/data/store');
const { createApp } = require('../src/app');
const { PRACTICE_PASSWORD } = require('../src/data/seed');

const OUTPUT_FILE = path.join(PROJECT_ROOT, 'docs', 'evidence', 'request-response-log.txt');
const RESULTS_CSV_FILE = path.join(PROJECT_ROOT, 'docs', 'validation-results.csv');
const ARRAY_DISPLAY_LIMIT = 4;
const silentLogger = { log() {}, warn() {}, error() {} };

// ---------------------------------------------------------------------------
// Log formatting helpers
// ---------------------------------------------------------------------------

function statusLine(status) {
  return `${status} ${STATUS_CODES[status] || ''}`.trim();
}

function redactRequestBody(body) {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    const copy = { ...body };
    if (typeof copy.password === 'string') copy.password = '<synthetic practice password - redacted>';
    return copy;
  }
  return body;
}

function redactResponse(value) {
  if (Array.isArray(value)) return value.map(redactResponse);
  if (value && typeof value === 'object') {
    const copy = {};
    for (const [key, item] of Object.entries(value)) {
      if (key === 'token' && typeof item === 'string') copy[key] = `<redacted JWT, ${item.length} characters>`;
      else copy[key] = redactResponse(item);
    }
    return copy;
  }
  return value;
}

/** Keeps long arrays readable: shows the first few items and a note for the rest. */
function summarize(value) {
  if (Array.isArray(value)) {
    if (value.length <= ARRAY_DISPLAY_LIMIT) return value.map(summarize);
    return [
      ...value.slice(0, ARRAY_DISPLAY_LIMIT).map(summarize),
      `... ${value.length - ARRAY_DISPLAY_LIMIT} more item(s) omitted for readability`,
    ];
  }
  if (value && typeof value === 'object') {
    const copy = {};
    for (const [key, item] of Object.entries(value)) copy[key] = summarize(item);
    return copy;
  }
  return value;
}

function indent(text, spaces) {
  const pad = ' '.repeat(spaces);
  return text
    .split('\n')
    .map((line) => pad + line)
    .join('\n');
}

/** Quotes a CSV cell when needed (RFC 4180 style). */
function csvCell(value) {
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

const errorOf = (res) => (res.body && res.body.error) || {};
const detailsOf = (res) => errorOf(res).details || [];
const fieldsOf = (res) => detailsOf(res).map((detail) => detail.field);
const messageFor = (res, field) => {
  const detail = detailsOf(res).find((item) => item.field === field);
  return detail ? detail.message : undefined;
};

// ---------------------------------------------------------------------------
// HTTP helper
// ---------------------------------------------------------------------------

function createClient(baseUrl) {
  return async function send(spec) {
    const headers = {};
    let payload;
    if (spec.rawBody !== undefined) {
      payload = spec.rawBody;
    } else if (spec.body !== undefined) {
      payload = JSON.stringify(spec.body);
      headers['Content-Type'] = 'application/json';
    }
    if (spec.contentType) headers['Content-Type'] = spec.contentType;
    if (spec.token) headers.Authorization = `Bearer ${spec.token}`;

    const response = await fetch(`${baseUrl}${spec.path}`, {
      method: spec.method,
      headers,
      body: payload,
    });
    const text = await response.text();
    let body = null;
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
    }
    return { status: response.status, headers: response.headers, body, text };
  };
}

// ---------------------------------------------------------------------------
// Case definitions
// ---------------------------------------------------------------------------

function buildCases(ctx) {
  const { tokens, store } = ctx;
  const send = ctx.send;

  return [
    {
      id: 'T01',
      kind: 'Normal input',
      title: 'Seeded customer logs in with valid credentials',
      method: 'POST',
      path: '/api/v1/auth/login',
      body: { email: 'customer.one@example.test', password: PRACTICE_PASSWORD },
      expected: '200 OK with a three-part Bearer token and the customer profile, without password data.',
      verify(res) {
        const user = (res.body && res.body.data && res.body.data.user) || {};
        const token = (res.body && res.body.data && res.body.data.token) || '';
        const leaks = /password_(hash|salt)/.test(res.text);
        return {
          observed: `${statusLine(res.status)}; token_type=${res.body?.data?.token_type}; JWT parts=${token.split('.').length}; user=${user.user_id} role=${user.role}; password fields in response=${leaks}`,
          checks: [
            ['status is 200', res.status === 200],
            ['a three-part JWT is returned', token.split('.').length === 3 && token.length > 40],
            ['user is USR-0005 with role customer', user.user_id === 'USR-0005' && user.role === 'customer'],
            ['no password_hash or password_salt in the response', !leaks],
          ],
        };
      },
    },
    {
      id: 'T02',
      kind: 'Supplied practice input',
      title: 'GET /services?limit=50 returns all 24 listings from practice-data.csv',
      method: 'GET',
      path: '/api/v1/services?limit=50',
      expected: '200 OK with 24 listings: open=11, pending=9, closed=4, first LISTING-0001, last LISTING-0024.',
      verify(res) {
        const items = (res.body && res.body.data) || [];
        const count = (status) => items.filter((item) => item.status === status).length;
        const first = items[0] || {};
        const last = items[items.length - 1] || {};
        const ok =
          res.status === 200 &&
          items.length === 24 &&
          res.body.meta.total === 24 &&
          count('open') === 11 &&
          count('pending') === 9 &&
          count('closed') === 4 &&
          first.listing_id === 'LISTING-0001' &&
          last.listing_id === 'LISTING-0024';
        return {
          observed: `${statusLine(res.status)}; meta.total=${res.body?.meta?.total}; returned=${items.length}; open=${count('open')}, pending=${count('pending')}, closed=${count('closed')}; first=${first.listing_id} (${first.provider}, ${first.category}, ${first.price}, ${first.status}); last=${last.listing_id}`,
          checks: [
            ['status is 200', res.status === 200],
            ['24 listings returned and meta.total is 24', items.length === 24 && res.body.meta.total === 24],
            ['status counts are open=11, pending=9, closed=4', ok],
            ['first listing is LISTING-0001 and last is LISTING-0024', first.listing_id === 'LISTING-0001' && last.listing_id === 'LISTING-0024'],
          ],
        };
      },
    },
    {
      id: 'T03',
      kind: 'Missing / empty input',
      title: 'POST /services with an empty JSON object lists every missing field',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: {},
      expected:
        '400 VALIDATION_ERROR with details for provider, category, price and status (listing_id is optional).',
      verify(res) {
        const fields = fieldsOf(res);
        const expectedFields = ['provider', 'category', 'price', 'status'];
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"; details fields=[${fields.join(', ')}]; e.g. price -> "${messageFor(res, 'price')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['code is VALIDATION_ERROR', errorOf(res).code === 'VALIDATION_ERROR'],
            ['details cover provider, category, price, status', JSON.stringify(fields) === JSON.stringify(expectedFields)],
            ['message is "Request validation failed."', errorOf(res).message === 'Request validation failed.'],
          ],
        };
      },
    },
    {
      id: 'T04',
      kind: 'Constraint violation',
      title: 'POST /services with a negative price is rejected',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { provider: 'Provider A', category: 'Electronics', price: -10, status: 'open' },
      expected: '400 VALIDATION_ERROR; price must be between 1 and 10000 (received -10).',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; price -> "${messageFor(res, 'price')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['code is VALIDATION_ERROR', errorOf(res).code === 'VALIDATION_ERROR'],
            ['price detail explains the allowed range', messageFor(res, 'price') === 'price must be between 1 and 10000 (received -10).'],
          ],
        };
      },
    },
    {
      id: 'T05',
      kind: 'Wrong type',
      title: 'POST /services with price sent as a string ("350") is rejected',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { provider: 'Provider A', category: 'Electronics', price: '350', status: 'open' },
      expected: '400 VALIDATION_ERROR; price must be a number (received string).',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; price -> "${messageFor(res, 'price')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['price detail reports the wrong type', messageFor(res, 'price') === 'price must be a number (received string).'],
          ],
        };
      },
    },
    {
      id: 'T06',
      kind: 'Constraint violation',
      title: 'POST /services with an unknown status ("archived") is rejected',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { provider: 'Provider A', category: 'Electronics', price: 120, status: 'archived' },
      expected: '400 VALIDATION_ERROR; status must be one of: open, pending, closed.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; status -> "${messageFor(res, 'status')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['status detail lists the allowed enum values', messageFor(res, 'status') === 'status must be one of: open, pending, closed.'],
          ],
        };
      },
    },
    {
      id: 'T07',
      kind: 'Constraint violation',
      title: 'POST /services with an unknown field ("owner") is rejected',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { provider: 'Provider A', category: 'Electronics', price: 120, status: 'open', owner: 'me' },
      expected: "400 VALIDATION_ERROR; Unknown field 'owner'. Allowed fields: listing_id, provider, category, price, status.",
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; owner -> "${messageFor(res, 'owner')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['unknown field is named with the allowed fields', messageFor(res, 'owner') === "Unknown field 'owner'. Allowed fields: listing_id, provider, category, price, status."],
          ],
        };
      },
    },
    {
      id: 'T08',
      kind: 'Format violation',
      title: 'POST /services with a malformed listing_id ("ITEM-1") is rejected',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { listing_id: 'ITEM-1', provider: 'Provider A', category: 'Electronics', price: 120, status: 'open' },
      expected: '400 VALIDATION_ERROR; listing_id must match LISTING-0000 (prefix LISTING- followed by four digits).',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; listing_id -> "${messageFor(res, 'listing_id')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['listing_id detail explains the expected format', /^listing_id must match LISTING-0000/.test(messageFor(res, 'listing_id') || '')],
          ],
        };
      },
    },
    {
      id: 'T09',
      kind: 'Uniqueness conflict',
      title: 'POST /services with an existing listing_id (LISTING-0001) conflicts',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { listing_id: 'LISTING-0001', provider: 'Provider A', category: 'Office', price: 120, status: 'open' },
      expected: "409 CONFLICT; Service listing 'LISTING-0001' already exists.",
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 409', res.status === 409],
            ['code is CONFLICT', errorOf(res).code === 'CONFLICT'],
            ['message names the duplicate identifier', errorOf(res).message === "Service listing 'LISTING-0001' already exists."],
          ],
        };
      },
    },
    {
      id: 'T10',
      kind: 'Unauthorized access',
      title: 'POST /services without an Authorization header is blocked',
      method: 'POST',
      path: '/api/v1/services',
      body: { provider: 'Provider A', category: 'Electronics', price: 120, status: 'open' },
      expected: '401 AUTH_REQUIRED with WWW-Authenticate: Bearer.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; WWW-Authenticate=${res.headers.get('www-authenticate')}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 401', res.status === 401],
            ['code is AUTH_REQUIRED', errorOf(res).code === 'AUTH_REQUIRED'],
            ['WWW-Authenticate header is Bearer', res.headers.get('www-authenticate') === 'Bearer'],
          ],
        };
      },
    },
    {
      id: 'T11',
      kind: 'Unauthorized access',
      title: 'POST /services with a tampered bearer token is blocked',
      method: 'POST',
      path: '/api/v1/services',
      token: ctx.tamperedCustomerToken,
      tokenLabel: 'tampered customer token',
      body: { provider: 'Provider A', category: 'Electronics', price: 120, status: 'open' },
      expected: '401 INVALID_TOKEN; Access token is invalid or has expired.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 401', res.status === 401],
            ['code is INVALID_TOKEN', errorOf(res).code === 'INVALID_TOKEN'],
            ['message is the generic invalid/expired message', errorOf(res).message === 'Access token is invalid or has expired.'],
          ],
        };
      },
    },
    {
      id: 'T12',
      kind: 'Forbidden role',
      title: 'A customer cannot create a service listing',
      method: 'POST',
      path: '/api/v1/services',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { provider: 'Provider A', category: 'Electronics', price: 120, status: 'open' },
      expected: '403 FORBIDDEN; the action requires one of the roles: provider, admin.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message lists the permitted roles', errorOf(res).message === 'This action requires one of the following roles: provider, admin.'],
          ],
        };
      },
    },
    {
      id: 'T13',
      kind: 'Ownership violation',
      title: "Provider B cannot modify Provider A's listing LISTING-0008",
      method: 'PATCH',
      path: '/api/v1/services/LISTING-0008',
      token: tokens.providerB,
      tokenLabel: 'Provider B',
      body: { price: 1 },
      expected: '403 FORBIDDEN; only the owning provider or an admin can modify the listing.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message explains the ownership rule', errorOf(res).message === 'Only the provider that owns this listing or an admin can modify it.'],
            ['listing price is still 42 in the datastore', store.data.services.find((s) => s.listing_id === 'LISTING-0008').price === 42],
          ],
        };
      },
    },
    {
      id: 'T14',
      kind: 'Owner allowed',
      title: 'Provider A updates their own listing LISTING-0008 (price 42 -> 50)',
      method: 'PATCH',
      path: '/api/v1/services/LISTING-0008',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { price: 50 },
      expected: '200 OK; price is 50 and provider stays Provider A.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        return {
          observed: `${statusLine(res.status)}; listing=${data.listing_id} provider=${data.provider} price=${data.price} status=${data.status}`,
          checks: [
            ['status is 200', res.status === 200],
            ['price is updated to 50', data.price === 50],
            ['listing identity and provider are unchanged', data.listing_id === 'LISTING-0008' && data.provider === 'Provider A'],
          ],
        };
      },
    },
    {
      id: 'T15',
      kind: 'Admin override',
      title: "An admin updates Provider A's listing LISTING-0011 (status closed -> open)",
      method: 'PATCH',
      path: '/api/v1/services/LISTING-0011',
      token: tokens.admin,
      tokenLabel: 'Admin',
      body: { status: 'open' },
      expected: '200 OK; status becomes open even though the admin does not own the listing.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        return {
          observed: `${statusLine(res.status)}; listing=${data.listing_id} provider=${data.provider} previous status=closed -> status=${data.status}`,
          checks: [
            ['status is 200', res.status === 200],
            ['status is updated to open', data.status === 'open'],
            ['provider remains Provider A', data.provider === 'Provider A'],
          ],
        };
      },
    },
    {
      id: 'T16',
      kind: 'Ownership violation',
      title: "Provider A cannot reassign their own listing LISTING-0019 to Provider B",
      method: 'PATCH',
      path: '/api/v1/services/LISTING-0019',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { provider: 'Provider B' },
      expected: '403 FORBIDDEN; providers cannot reassign a listing to another provider.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message explains the reassignment rule', errorOf(res).message === 'Providers cannot reassign a listing to another provider.'],
          ],
        };
      },
    },
    {
      id: 'T17',
      kind: 'Normal input',
      title: 'Customer One creates a booking for the open listing LISTING-0001',
      method: 'POST',
      path: '/api/v1/bookings',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { listing_id: 'LISTING-0001', note: 'Practice request: please confirm availability for next week.' },
      expected: '201 Created; BOOKING-0001 in status pending with provider/category/price snapshot from the listing.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        const history = data.status_history || [];
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status} listing=${data.listing_id} provider=${data.provider} category=${data.category} price=${data.price} history=[${history.map((h) => h.status).join(' -> ')}] Location=${res.headers.get('location')}`,
          checks: [
            ['status is 201', res.status === 201],
            ['booking id is BOOKING-0001 with status pending', data.booking_id === 'BOOKING-0001' && data.status === 'pending'],
            ['snapshot copied from listing (Provider C, Electronics, 352)', data.provider === 'Provider C' && data.category === 'Electronics' && data.price === 352],
            ['status_history has the initial pending entry by USR-0005', history.length === 1 && history[0].status === 'pending' && history[0].changed_by === 'USR-0005'],
            ['Location header points at the new booking', res.headers.get('location') === '/api/v1/bookings/BOOKING-0001'],
          ],
        };
      },
    },
    {
      id: 'T18',
      kind: 'Normal input',
      title: 'Customer One creates a second booking (LISTING-0002) without a note',
      method: 'POST',
      path: '/api/v1/bookings',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { listing_id: 'LISTING-0002' },
      expected: '201 Created; BOOKING-0002 in status pending with note=null (omitted optional value is not invented).',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status} listing=${data.listing_id} price=${data.price} note=${JSON.stringify(data.note)}`,
          checks: [
            ['status is 201', res.status === 201],
            ['booking id is BOOKING-0002 with status pending', data.booking_id === 'BOOKING-0002' && data.status === 'pending'],
            ['omitted note is stored as null', data.note === null],
            ['price snapshot is 331', data.price === 331],
          ],
        };
      },
    },
    {
      id: 'T19',
      kind: 'Conflict',
      title: 'Customer One cannot open a second active booking for the same listing',
      method: 'POST',
      path: '/api/v1/bookings',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { listing_id: 'LISTING-0001', note: 'Duplicate attempt while BOOKING-0001 is still active.' },
      expected: '409 CONFLICT; an active booking (BOOKING-0001) already exists for this listing.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 409', res.status === 409],
            ['code is CONFLICT', errorOf(res).code === 'CONFLICT'],
            ['message names the existing active booking', errorOf(res).message === "You already have an active booking (BOOKING-0001) for listing 'LISTING-0001'."],
          ],
        };
      },
    },
    {
      id: 'T20',
      kind: 'Conflict',
      title: 'Customer One cannot book LISTING-0006 because its status is pending, not open',
      method: 'POST',
      path: '/api/v1/bookings',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { listing_id: 'LISTING-0006' },
      expected: "409 CONFLICT; listing 'LISTING-0006' is not open for bookings (current status: pending).",
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 409', res.status === 409],
            ['code is CONFLICT', errorOf(res).code === 'CONFLICT'],
            ['message reports the current listing status', errorOf(res).message === "Service listing 'LISTING-0006' is not open for bookings (current status: pending)."],
          ],
        };
      },
    },
    {
      id: 'T21',
      kind: 'Forbidden role',
      title: 'A provider cannot create a booking request',
      method: 'POST',
      path: '/api/v1/bookings',
      token: tokens.providerA,
      tokenLabel: 'Provider A',
      body: { listing_id: 'LISTING-0003' },
      expected: '403 FORBIDDEN; the action requires the customer role.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message lists customer as the required role', errorOf(res).message === 'This action requires one of the following roles: customer.'],
          ],
        };
      },
    },
    {
      id: 'T22',
      kind: 'Forbidden action',
      title: 'Customer One cannot confirm their own booking BOOKING-0002',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0002',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { status: 'confirmed' },
      expected: '403 FORBIDDEN; customers may only cancel their own bookings.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message limits customers to cancelling', errorOf(res).message === "Customers may only cancel their own bookings (requested status 'confirmed')."],
          ],
        };
      },
    },
    {
      id: 'T23',
      kind: 'Normal workflow',
      title: 'Customer One cancels their own pending booking BOOKING-0002',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0002',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { status: 'cancelled' },
      expected: '200 OK; status becomes cancelled and status_history records pending -> cancelled.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        const history = (data.status_history || []).map((entry) => `${entry.status} by ${entry.changed_by}`);
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status}; history=[${history.join(', ')}]`,
          checks: [
            ['status is 200', res.status === 200],
            ['booking status is cancelled', data.status === 'cancelled'],
            ['history is pending -> cancelled with the customer as actor', history.join(',') === 'pending by USR-0005,cancelled by USR-0005'],
          ],
        };
      },
    },
    {
      id: 'T24',
      kind: 'Normal workflow',
      title: 'Provider C confirms the pending booking BOOKING-0001',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0001',
      token: tokens.providerC,
      tokenLabel: 'Provider C',
      body: { status: 'confirmed' },
      expected: '200 OK; status becomes confirmed and status_history records pending -> confirmed by USR-0004.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        const history = (data.status_history || []).map((entry) => `${entry.status} by ${entry.changed_by}`);
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status}; history=[${history.join(', ')}]`,
          checks: [
            ['status is 200', res.status === 200],
            ['booking status is confirmed', data.status === 'confirmed'],
            ['history is pending -> confirmed with USR-0004 as the second actor', history.join(',') === 'pending by USR-0005,confirmed by USR-0004'],
          ],
        };
      },
    },
    {
      id: 'T25',
      kind: 'Ownership violation',
      title: "Customer Two cannot cancel Customer One's booking BOOKING-0001",
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0001',
      token: tokens.customerTwo,
      tokenLabel: 'Customer Two',
      body: { status: 'cancelled' },
      expected: '403 FORBIDDEN; customers can only change the status of their own bookings.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message explains the ownership rule', errorOf(res).message === 'You can only change the status of your own bookings.'],
            ['booking is still confirmed in the datastore', store.data.bookings.find((b) => b.booking_id === 'BOOKING-0001').status === 'confirmed'],
          ],
        };
      },
    },
    {
      id: 'T26',
      kind: 'Ownership violation',
      title: 'Provider B cannot complete BOOKING-0001, which belongs to Provider C',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0001',
      token: tokens.providerB,
      tokenLabel: 'Provider B',
      body: { status: 'completed' },
      expected: '403 FORBIDDEN; providers can only manage bookings addressed to their own provider account.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message explains the provider scope', errorOf(res).message === 'You can only manage bookings addressed to your own provider account.'],
          ],
        };
      },
    },
    {
      id: 'T27',
      kind: 'Normal workflow',
      title: 'Provider C completes the confirmed booking BOOKING-0001',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0001',
      token: tokens.providerC,
      tokenLabel: 'Provider C',
      body: { status: 'completed' },
      expected: '200 OK; status becomes completed with a three-entry audit trail (pending -> confirmed -> completed).',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        const history = (data.status_history || []).map((entry) => entry.status);
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status}; history=[${history.join(' -> ')}]`,
          checks: [
            ['status is 200', res.status === 200],
            ['booking status is completed', data.status === 'completed'],
            ['history has three entries in order', history.join(',') === 'pending,confirmed,completed'],
          ],
        };
      },
    },
    {
      id: 'T28',
      kind: 'Normal workflow',
      title: 'Customer Two creates a booking (BOOKING-0003) for LISTING-0003 (Provider B)',
      method: 'POST',
      path: '/api/v1/bookings',
      token: tokens.customerTwo,
      tokenLabel: 'Customer Two',
      body: { listing_id: 'LISTING-0003', note: 'Practice request from the second customer account.' },
      expected: '201 Created; BOOKING-0003 in status pending, addressed to Provider B.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status} customer=${data.customer_id} provider=${data.provider} category=${data.category} price=${data.price}`,
          checks: [
            ['status is 201', res.status === 201],
            ['booking id is BOOKING-0003 with status pending', data.booking_id === 'BOOKING-0003' && data.status === 'pending'],
            ['booking is addressed to Provider B with price 388', data.provider === 'Provider B' && data.price === 388 && data.category === 'Office'],
          ],
        };
      },
    },
    {
      id: 'T29',
      kind: 'Constraint violation (workflow)',
      title: 'Provider B cannot jump BOOKING-0003 straight from pending to completed',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0003',
      token: tokens.providerB,
      tokenLabel: 'Provider B',
      body: { status: 'completed' },
      expected: "409 CONFLICT; invalid transition from 'pending' to 'completed'; allowed next statuses: confirmed, rejected, cancelled.",
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 409', res.status === 409],
            ['code is CONFLICT', errorOf(res).code === 'CONFLICT'],
            ['message lists the allowed next statuses', errorOf(res).message === "Invalid status transition from 'pending' to 'completed'. Allowed next statuses: confirmed, rejected, cancelled."],
            ['booking is still pending in the datastore', store.data.bookings.find((b) => b.booking_id === 'BOOKING-0003').status === 'pending'],
          ],
        };
      },
    },
    {
      id: 'T30',
      kind: 'Conflict',
      title: 'Provider B cannot delete LISTING-0003 while BOOKING-0003 is still pending',
      method: 'DELETE',
      path: '/api/v1/services/LISTING-0003',
      token: tokens.providerB,
      tokenLabel: 'Provider B',
      expected: "409 CONFLICT; the listing has 1 active booking (pending or confirmed) and cannot be deleted.",
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 409', res.status === 409],
            ['code is CONFLICT', errorOf(res).code === 'CONFLICT'],
            ['message states the active booking count', errorOf(res).message === "Cannot delete listing 'LISTING-0003' while it has 1 active booking(s) (pending or confirmed). Cancel or complete them first."],
            ['listing still exists in the datastore', store.data.services.some((s) => s.listing_id === 'LISTING-0003')],
          ],
        };
      },
    },
    {
      id: 'T31',
      kind: 'Normal workflow',
      title: 'Customer Two cancels their own pending booking BOOKING-0003',
      method: 'PATCH',
      path: '/api/v1/bookings/BOOKING-0003',
      token: tokens.customerTwo,
      tokenLabel: 'Customer Two',
      body: { status: 'cancelled' },
      expected: '200 OK; status becomes cancelled, so LISTING-0003 no longer has an active booking.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        return {
          observed: `${statusLine(res.status)}; booking=${data.booking_id} status=${data.status}; history=[${(data.status_history || []).map((h) => h.status).join(' -> ')}]`,
          checks: [
            ['status is 200', res.status === 200],
            ['booking status is cancelled', data.status === 'cancelled'],
            ['history is pending -> cancelled', (data.status_history || []).map((h) => h.status).join(',') === 'pending,cancelled'],
          ],
        };
      },
    },
    {
      id: 'T32',
      kind: 'Normal workflow',
      title: 'Provider B deletes LISTING-0003 now that its only booking is cancelled',
      method: 'DELETE',
      path: '/api/v1/services/LISTING-0003',
      token: tokens.providerB,
      tokenLabel: 'Provider B',
      expected: '204 No Content; the listing is removed but BOOKING-0003 keeps its snapshot.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; response body length=${res.text.length}; listing exists=${store.data.services.some((s) => s.listing_id === 'LISTING-0003')}; BOOKING-0003 snapshot price=${store.data.bookings.find((b) => b.booking_id === 'BOOKING-0003').price}`,
          checks: [
            ['status is 204', res.status === 204],
            ['response body is empty', res.text.length === 0],
            ['listing is gone from the datastore', !store.data.services.some((s) => s.listing_id === 'LISTING-0003')],
            ['BOOKING-0003 snapshot is preserved', store.data.bookings.find((b) => b.booking_id === 'BOOKING-0003').price === 388],
          ],
        };
      },
    },
    {
      id: 'T33',
      kind: 'Constraint violation (privilege)',
      title: 'Self-registration with role "admin" is rejected',
      method: 'POST',
      path: '/api/v1/auth/register',
      body: {
        name: 'Practice Self-Made Admin',
        email: 'selfmade.admin@example.test',
        password: 'Password123',
        role: 'admin',
      },
      expected: '400 VALIDATION_ERROR; role must be one of: customer, provider (admin accounts cannot be self-registered).',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; role -> "${messageFor(res, 'role')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['role detail limits self-registration to customer or provider', messageFor(res, 'role') === 'role must be one of: customer, provider (admin accounts cannot be self-registered).'],
            ['no new user was created', store.data.users.length === 6],
          ],
        };
      },
    },
    {
      id: 'T34',
      kind: 'Normal input',
      title: 'Self-registration of a valid customer account succeeds',
      method: 'POST',
      path: '/api/v1/auth/register',
      body: {
        name: 'Practice Customer Three',
        email: 'customer.three@example.test',
        password: 'Password123',
        role: 'customer',
      },
      expected: '201 Created; new user USR-0007 with role customer and a usable bearer token is returned.',
      verify(res) {
        const data = (res.body && res.body.data) || {};
        const user = data.user || {};
        return {
          observed: `${statusLine(res.status)}; user=${user.user_id} role=${user.role} email=${user.email}; token returned=${typeof data.token === 'string' && data.token.split('.').length === 3}; password fields present=${/password_(hash|salt)/.test(res.text)}`,
          checks: [
            ['status is 201', res.status === 201],
            ['user is USR-0007 with role customer', user.user_id === 'USR-0007' && user.role === 'customer'],
            ['a three-part token is returned', typeof data.token === 'string' && data.token.split('.').length === 3],
            ['no password fields are returned', !/password_(hash|salt)/.test(res.text)],
          ],
        };
      },
    },
    {
      id: 'T35',
      kind: 'Privilege escalation attempt',
      title: 'Customer One cannot change their own role to admin',
      method: 'PATCH',
      path: '/api/v1/users/USR-0005',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      body: { role: 'admin' },
      expected: '403 FORBIDDEN; only admins can change role or provider_name.',
      verify(res) {
        const actor = store.data.users.find((user) => user.user_id === 'USR-0005');
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"; USR-0005 role in datastore=${actor.role}`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['role is unchanged in the datastore', actor.role === 'customer'],
          ],
        };
      },
    },
    {
      id: 'T36',
      kind: 'Admin access',
      title: 'Admin lists all users after the new registration',
      method: 'GET',
      path: '/api/v1/users?limit=50',
      token: tokens.admin,
      tokenLabel: 'Admin',
      expected: '200 OK with 7 users (1 admin, 3 providers, 3 customers), no password hashes or salts.',
      verify(res) {
        const items = (res.body && res.body.data) || [];
        const roleCount = (role) => items.filter((user) => user.role === role).length;
        const leaks = /password_(hash|salt)/.test(res.text);
        return {
          observed: `${statusLine(res.status)}; meta.total=${res.body?.meta?.total}; users=${items.length}; admin=${roleCount('admin')}, provider=${roleCount('provider')}, customer=${roleCount('customer')}; password fields present=${leaks}`,
          checks: [
            ['status is 200', res.status === 200],
            ['7 users returned (1 admin, 3 providers, 3 customers)', items.length === 7 && roleCount('admin') === 1 && roleCount('provider') === 3 && roleCount('customer') === 3],
            ['no password_hash or password_salt in the response', !leaks],
          ],
        };
      },
    },
    {
      id: 'T37',
      kind: 'Forbidden role',
      title: 'A customer cannot list users',
      method: 'GET',
      path: '/api/v1/users',
      token: tokens.customerOne,
      tokenLabel: 'Customer One',
      expected: '403 FORBIDDEN; the action requires the admin role.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 403', res.status === 403],
            ['code is FORBIDDEN', errorOf(res).code === 'FORBIDDEN'],
            ['message lists admin as the required role', errorOf(res).message === 'This action requires one of the following roles: admin.'],
          ],
        };
      },
    },
    {
      id: 'T38',
      kind: 'Authentication failure',
      title: 'Login with a wrong password returns a generic 401',
      method: 'POST',
      path: '/api/v1/auth/login',
      body: { email: 'customer.one@example.test', password: 'DefinitelyNotThePassword1' },
      expected: '401 INVALID_CREDENTIALS; Invalid email or password.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 401', res.status === 401],
            ['code is INVALID_CREDENTIALS', errorOf(res).code === 'INVALID_CREDENTIALS'],
            ['message does not reveal whether the email exists', errorOf(res).message === 'Invalid email or password.'],
          ],
        };
      },
    },
    {
      id: 'T39',
      kind: 'Malformed input',
      title: 'Malformed JSON is rejected before any validation runs',
      method: 'POST',
      path: '/api/v1/auth/login',
      rawBody: '{"email": "customer.one@example.test", ',
      contentType: 'application/json',
      expected: '400 INVALID_JSON; Request body contains malformed JSON.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['code is INVALID_JSON', errorOf(res).code === 'INVALID_JSON'],
            ['message explains the malformed JSON body', errorOf(res).message === 'Request body contains malformed JSON.'],
          ],
        };
      },
    },
    {
      id: 'T40',
      kind: 'Unsupported input',
      title: 'A request with Content-Type text/plain is rejected with 415',
      method: 'POST',
      path: '/api/v1/auth/login',
      rawBody: 'email=customer.one@example.test&password=something',
      contentType: 'text/plain',
      expected: '415 UNSUPPORTED_MEDIA_TYPE; Content-Type must be application/json for requests with a body.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 415', res.status === 415],
            ['code is UNSUPPORTED_MEDIA_TYPE', errorOf(res).code === 'UNSUPPORTED_MEDIA_TYPE'],
            ['message states the required Content-Type', errorOf(res).message === 'Content-Type must be application/json for requests with a body.'],
          ],
        };
      },
    },
    {
      id: 'T41',
      kind: 'Constraint violation (query)',
      title: 'GET /services with an invalid status filter (?status=archived) is rejected',
      method: 'GET',
      path: '/api/v1/services?status=archived',
      expected: '400 VALIDATION_ERROR; status must be one of: open, pending, closed.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"; status -> "${messageFor(res, 'status')}"`,
          checks: [
            ['status is 400', res.status === 400],
            ['code is VALIDATION_ERROR', errorOf(res).code === 'VALIDATION_ERROR'],
            ['status detail lists the allowed enum values', messageFor(res, 'status') === 'status must be one of: open, pending, closed.'],
          ],
        };
      },
    },
    {
      id: 'T42',
      kind: 'Not found',
      title: 'GET /services/LISTING-9999 (well-formed but unknown) returns 404',
      method: 'GET',
      path: '/api/v1/services/LISTING-9999',
      expected: "404 NOT_FOUND; Service listing 'LISTING-9999' was not found.",
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 404', res.status === 404],
            ['code is NOT_FOUND', errorOf(res).code === 'NOT_FOUND'],
            ['message names the missing listing', errorOf(res).message === "Service listing 'LISTING-9999' was not found."],
          ],
        };
      },
    },
    {
      id: 'T43',
      kind: 'Not found',
      title: 'GET /api/v1/unknown (unknown route) returns a JSON 404',
      method: 'GET',
      path: '/api/v1/unknown',
      expected: '404 NOT_FOUND; Route GET /api/v1/unknown was not found.',
      verify(res) {
        return {
          observed: `${statusLine(res.status)}; code=${errorOf(res).code}; message="${errorOf(res).message}"`,
          checks: [
            ['status is 404', res.status === 404],
            ['code is NOT_FOUND', errorOf(res).code === 'NOT_FOUND'],
            ['message names the method and path', errorOf(res).message === 'Route GET /api/v1/unknown was not found.'],
          ],
        };
      },
    },
    {
      id: 'T44',
      kind: 'Final audit check',
      title: 'Admin lists all bookings after the workflow: audit trail and snapshot remain intact',
      method: 'GET',
      path: '/api/v1/bookings?limit=50',
      token: tokens.admin,
      tokenLabel: 'Admin',
      expected: '200 OK with 3 bookings: BOOKING-0001 completed, BOOKING-0002 cancelled, BOOKING-0003 cancelled (snapshot kept after its listing was deleted).',
      verify(res) {
        const items = (res.body && res.body.data) || [];
        const summary = items.map((b) => `${b.booking_id}:${b.status}`).join(', ');
        const third = items.find((b) => b.booking_id === 'BOOKING-0003') || {};
        const first = items.find((b) => b.booking_id === 'BOOKING-0001') || {};
        return {
          observed: `${statusLine(res.status)}; meta.total=${res.body?.meta?.total}; ${summary}; BOOKING-0003 snapshot: listing=${third.listing_id}, provider=${third.provider}, price=${third.price}; BOOKING-0001 history=[${(first.status_history || []).map((h) => h.status).join(' -> ')}]`,
          checks: [
            ['status is 200', res.status === 200],
            ['exactly 3 bookings exist with the expected final statuses', summary === 'BOOKING-0001:completed, BOOKING-0002:cancelled, BOOKING-0003:cancelled'],
            ['BOOKING-0003 keeps its listing snapshot after LISTING-0003 was deleted', third.listing_id === 'LISTING-0003' && third.provider === 'Provider B' && third.price === 388],
            ['BOOKING-0001 keeps its three-step history', (first.status_history || []).map((h) => h.status).join(',') === 'pending,confirmed,completed'],
          ],
        };
      },
    },
  ];
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

function formatCaseBlock(testCase, res, outcome) {
  const lines = [];
  lines.push('-'.repeat(80));
  lines.push(`[${testCase.id}] ${testCase.kind} - ${testCase.title}`);
  lines.push('-'.repeat(80));
  lines.push('REQUEST');
  lines.push(`  ${testCase.method} ${testCase.path}`);
  if (testCase.tokenLabel) lines.push(`  Authorization: Bearer <${testCase.tokenLabel} access token - redacted>`);
  if (testCase.contentType) lines.push(`  Content-Type: ${testCase.contentType}`);
  else if (testCase.body !== undefined) lines.push('  Content-Type: application/json');
  if (testCase.rawBody !== undefined) lines.push(`  ${testCase.rawBody}`);
  else if (testCase.body !== undefined) lines.push(`  ${JSON.stringify(redactRequestBody(testCase.body))}`);
  else lines.push('  (no request body)');

  lines.push('RESPONSE');
  lines.push(`  ${statusLine(res.status)}`);
  lines.push(`  Content-Type: ${res.headers.get('content-type') || '(none)'}`);
  const requestId = res.headers.get('x-request-id');
  if (requestId) lines.push(`  X-Request-Id: ${requestId}`);
  const location = res.headers.get('location');
  if (location) lines.push(`  Location: ${location}`);
  if (res.body !== null) {
    const printable = summarize(redactResponse(res.body));
    lines.push(indent(JSON.stringify(printable, null, 2), 2));
  } else {
    lines.push(`  ${res.text.length === 0 ? '(empty body)' : res.text}`);
  }

  lines.push(`EXPECTED: ${testCase.expected}`);
  lines.push(`OBSERVED: ${outcome.observed}`);
  lines.push('CHECKS');
  for (const [label, ok] of outcome.checks) lines.push(`  [${ok ? 'PASS' : 'FAIL'}] ${label}`);
  lines.push(`RESULT  : ${outcome.checks.every(([, ok]) => ok) ? 'PASS' : 'FAIL'}`);
  lines.push('');
  return lines.join('\n');
}

async function main() {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swynex-evidence-'));
  const dbFile = path.join(tempDir, 'db.json');
  // Deliberately self-contained: an ephemeral test-only signing key and a throw-away datastore.
  const config = loadConfig({
    NODE_ENV: 'test',
    JWT_SECRET: 'evidence-run-only-ephemeral-secret-0123456789abcdef',
    JWT_EXPIRES_IN: '1h',
    DATA_FILE: dbFile,
  });
  const store = createStore({ file: dbFile, csvFile: config.csvFile });
  store.init({ autoSeed: true });

  const app = createApp({ config, store, logger: silentLogger });
  const server = await new Promise((resolve) => {
    const listener = app.listen(0, '127.0.0.1', () => resolve(listener));
  });
  const { port } = server.address();
  const send = createClient(`http://127.0.0.1:${port}`);

  try {
    // Obtain role tokens silently; T01 demonstrates the login exchange explicitly.
    const tokenFor = async (email) => {
      const res = await send({
        method: 'POST',
        path: '/api/v1/auth/login',
        body: { email, password: PRACTICE_PASSWORD },
      });
      if (res.status !== 200) throw new Error(`Evidence setup login failed for ${email}: ${res.status} ${res.text}`);
      return res.body.data.token;
    };
    const tokens = {
      admin: await tokenFor('admin@example.test'),
      providerA: await tokenFor('provider.a@example.test'),
      providerB: await tokenFor('provider.b@example.test'),
      providerC: await tokenFor('provider.c@example.test'),
      customerOne: await tokenFor('customer.one@example.test'),
      customerTwo: await tokenFor('customer.two@example.test'),
    };
    const customerToken = tokens.customerOne;
    const tamperedCustomerToken = `${customerToken.slice(0, -1)}${customerToken.endsWith('a') ? 'b' : 'a'}`;

    const ctx = { tokens, store, send, tamperedCustomerToken };
    const cases = buildCases(ctx);

    const header = [
      '='.repeat(80),
      'SWYNEX MERN Stack Development Internship - Task 02: Build Express API',
      'Validation evidence: request/response log (fictional practice project)',
      '='.repeat(80),
      `Generated (UTC) : ${new Date().toISOString()}`,
      `Runtime         : Node.js ${process.version} on ${process.platform}`,
      'API under test  : local in-process instance on an ephemeral 127.0.0.1 port',
      'Base path       : /api/v1',
      'Datastore       : fresh temporary JSON datastore seeded from data/input/practice-data.csv',
      '                  (24 listings) plus 6 synthetic practice users; data/db.json is not touched',
      'Authentication  : Bearer JWTs obtained via POST /api/v1/auth/login',
      'Redactions      : JWTs and the synthetic practice password are replaced in this log',
      'Method          : each case sends a real HTTP request over loopback and asserts its',
      '                  expected status, error code and key fields before logging PASS/FAIL',
      'Reproduce with  : npm run evidence',
      '='.repeat(80),
      '',
    ].join('\n');

    const blocks = [];
    const results = [];
    for (const testCase of cases) {
      // eslint-disable-next-line no-await-in-loop
      const res = await send(testCase);
      const outcome = testCase.verify(res);
      const passed = outcome.checks.every(([, ok]) => ok);
      results.push({ id: testCase.id, passed, checks: outcome.checks.length, testCase, outcome });
      blocks.push(formatCaseBlock(testCase, res, outcome));
    }

    const passedCases = results.filter((item) => item.passed);
    const totalChecks = results.reduce((sum, item) => sum + item.checks, 0);
    const footer = [
      '='.repeat(80),
      `SUMMARY: ${passedCases.length}/${results.length} cases passed (${totalChecks} individual checks)`,
      '='.repeat(80),
      '',
    ].join('\n');

    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(OUTPUT_FILE, `${header}${blocks.join('\n')}${footer}`, 'utf8');

    // Filled copy of the supplied validation-template.csv (same six columns, same row order).
    const csvHeader = ['test_id', 'test_case', 'expected', 'observed', 'pass_fail', 'evidence'];
    const csvRows = results.map(({ id, passed, testCase, outcome }) => [
      id,
      `${testCase.kind}: ${testCase.title}`,
      testCase.expected,
      outcome.observed,
      passed ? 'PASS' : 'FAIL',
      `docs/evidence/request-response-log.txt [${id}]; docs/evidence/test-output.txt`,
    ]);
    const csv = [csvHeader, ...csvRows].map((row) => row.map(csvCell).join(',')).join('\n');
    fs.writeFileSync(RESULTS_CSV_FILE, `${csv}\n`, 'utf8');

    console.log(`SWYNEX Task 02 validation evidence`);
    console.log(`Cases passed : ${passedCases.length}/${results.length} (${totalChecks} checks)`);
    console.log(`Log written  : ${path.relative(PROJECT_ROOT, OUTPUT_FILE)}`);
    console.log(`CSV written  : ${path.relative(PROJECT_ROOT, RESULTS_CSV_FILE)}`);
    if (passedCases.length !== results.length) {
      const failed = results.filter((item) => !item.passed).map((item) => item.id);
      console.error(`FAILED cases: ${failed.join(', ')}`);
      process.exitCode = 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(`[evidence] ${error.stack || error.message}`);
  process.exit(1);
});
