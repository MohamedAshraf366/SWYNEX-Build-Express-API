'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, errorFields, errorMessageFor } = require('./helpers');

let ctx;
let tokens;

before(async () => {
  ctx = await startTestServer();
  tokens = await ctx.tokens();
});

after(async () => {
  await ctx.close();
});

/** Sends a request expected to fail validation and checks status, code and the failing field. */
async function expectValidationError(method, urlPath, options, expected) {
  const res = await ctx.request(method, urlPath, options);
  const expectedStatus = expected.status ?? 400;
  assert.equal(res.status, expectedStatus, `Expected ${expectedStatus}, received ${res.status}: ${res.text}`);
  assert.equal(res.body.error.code, expected.code ?? 'VALIDATION_ERROR');
  if (expected.field) {
    assert.ok(
      errorFields(res).includes(expected.field),
      `Expected a detail for '${expected.field}', received ${JSON.stringify(res.body.error.details)}`
    );
  }
  if (expected.message && expected.field) {
    const actualMessage = errorMessageFor(res, expected.field);
    if (expected.message instanceof RegExp) assert.match(actualMessage, expected.message);
    else assert.equal(actualMessage, expected.message);
  }
  return res;
}

// ---------------------------------------------------------------------------
// Registration and login input checks
// ---------------------------------------------------------------------------

test('POST /auth/register with an empty object reports every required field', async () => {
  const res = await expectValidationError('POST', '/api/v1/auth/register', { body: {} }, { field: 'name' });
  assert.deepEqual(errorFields(res).sort(), ['email', 'name', 'password', 'role']);
  assert.equal(errorMessageFor(res, 'name'), 'name is required.');
});

test('POST /auth/register rejects an invalid email address', async () => {
  await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    { body: { name: 'Practice User', email: 'not-an-email', password: 'Password123', role: 'customer' } },
    { field: 'email', message: 'email must be a valid email address.' }
  );
});

test('POST /auth/register enforces the password rules (length and letter + number)', async () => {
  const base = { name: 'Practice User', email: 'new.user@example.test', role: 'customer' };
  await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    { body: { ...base, password: 'Ab1' } },
    { field: 'password', message: /at least 8 characters/ }
  );
  await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    { body: { ...base, password: 'abcdefghij' } },
    { field: 'password', message: /at least one letter and one number/ }
  );
  await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    { body: { ...base, password: 12345678 } },
    { field: 'password', message: /must be a string \(received number\)/ }
  );
});

test('POST /auth/register refuses self-registration with the admin role', async () => {
  const res = await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    {
      body: {
        name: 'Practice User',
        email: 'new.admin@example.test',
        password: 'Password123',
        role: 'admin',
      },
    },
    { field: 'role' }
  );
  assert.equal(
    errorMessageFor(res, 'role'),
    'role must be one of: customer, provider (admin accounts cannot be self-registered).'
  );
});

test('POST /auth/register requires provider_name for providers and forbids it for customers', async () => {
  await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    {
      body: {
        name: 'Practice Provider D',
        email: 'provider.d@example.test',
        password: 'Password123',
        role: 'provider',
      },
    },
    { field: 'provider_name', message: 'provider_name is required when role is provider.' }
  );

  await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    {
      body: {
        name: 'Practice Customer',
        email: 'customer.extra@example.test',
        password: 'Password123',
        role: 'customer',
        provider_name: 'Provider D',
      },
    },
    { field: 'provider_name', message: 'provider_name is only allowed when role is provider.' }
  );
});

test('POST /auth/register rejects unknown fields such as is_admin', async () => {
  const res = await expectValidationError(
    'POST',
    '/api/v1/auth/register',
    {
      body: {
        name: 'Practice User',
        email: 'new.user@example.test',
        password: 'Password123',
        role: 'customer',
        is_admin: true,
      },
    },
    { field: 'is_admin', message: "Unknown field 'is_admin'. Allowed fields: name, email, password, role, provider_name." }
  );
  assert.equal(res.body.error.details.length, 1);
});

test('POST /auth/login rejects a missing or empty body', async () => {
  const empty = await expectValidationError('POST', '/api/v1/auth/login', { body: {} }, { field: 'email' });
  assert.deepEqual(errorFields(empty).sort(), ['email', 'password']);

  const blank = await expectValidationError(
    'POST',
    '/api/v1/auth/login',
    { body: { email: '   ', password: '' } },
    { field: 'email', message: 'email must not be empty.' }
  );
  assert.equal(errorMessageFor(blank, 'password'), 'password must not be empty.');
});

test('request bodies must be JSON objects sent with Content-Type: application/json', async () => {
  const malformed = await expectValidationError(
    'POST',
    '/api/v1/auth/login',
    { rawBody: '{"email": "customer.one@example.test", ', contentType: 'application/json' },
    { status: 400, code: 'INVALID_JSON' }
  );
  assert.equal(malformed.body.error.message, 'Request body contains malformed JSON.');

  await expectValidationError(
    'POST',
    '/api/v1/auth/login',
    { rawBody: 'email=test', contentType: 'text/plain' },
    { status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' }
  );

  await expectValidationError(
    'POST',
    '/api/v1/auth/login',
    { rawBody: '{"email":"a@b.test","password":"x"}' },
    { status: 415, code: 'UNSUPPORTED_MEDIA_TYPE' }
  );

  await expectValidationError(
    'POST',
    '/api/v1/auth/login',
    { rawBody: '[]', contentType: 'application/json' },
    { field: '_body', message: 'Request body must be a JSON object.' }
  );

  await expectValidationError(
    'POST',
    '/api/v1/auth/login',
    { rawBody: '"just a string"', contentType: 'application/json' },
    { status: 400, code: 'INVALID_JSON' }
  );
});

test('request bodies larger than 100kb are rejected with 413 PAYLOAD_TOO_LARGE', async () => {
  const res = await ctx.request('POST', '/api/v1/auth/login', {
    body: { email: 'customer.one@example.test', password: 'x'.repeat(110 * 1024) },
  });
  assert.equal(res.status, 413);
  assert.equal(res.body.error.code, 'PAYLOAD_TOO_LARGE');
  assert.match(res.body.error.message, /100kb/);
});

test('POST /auth/register normalises email case and whitespace, and never returns password data', async () => {
  const res = await ctx.request('POST', '/api/v1/auth/register', {
    body: {
      name: '  Practice Provider D  ',
      email: '  Provider.D@Example.TEST ',
      password: 'Password123',
      role: 'provider',
      provider_name: 'Provider D',
    },
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.data.user.email, 'provider.d@example.test');
  assert.equal(res.body.data.user.name, 'Practice Provider D');
  assert.equal(res.body.data.user.role, 'provider');
  assert.equal(res.body.data.user.provider_name, 'Provider D');
  assert.match(res.body.data.token, /^eyJ/);
  assert.equal(res.body.data.token_type, 'Bearer');
  assert.ok(!res.text.includes('password_hash'));
  assert.ok(!res.text.includes('password_salt'));
  assert.ok(!res.text.includes('Password123'));

  const me = await ctx.request('GET', '/api/v1/auth/me', { token: res.body.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.user_id, res.body.data.user.user_id);
});

test('POST /auth/register returns 409 for a duplicate email or provider name', async () => {
  const duplicateEmail = await ctx.request('POST', '/api/v1/auth/register', {
    body: {
      name: 'Another Practice Customer',
      email: 'CUSTOMER.ONE@example.test',
      password: 'Password123',
      role: 'customer',
    },
  });
  assert.equal(duplicateEmail.status, 409);
  assert.equal(duplicateEmail.body.error.code, 'CONFLICT');
  assert.equal(duplicateEmail.body.error.message, 'An account with this email already exists.');

  const duplicateProvider = await ctx.request('POST', '/api/v1/auth/register', {
    body: {
      name: 'Practice Provider Clone',
      email: 'provider.clone@example.test',
      password: 'Password123',
      role: 'provider',
      provider_name: 'provider a',
    },
  });
  assert.equal(duplicateProvider.status, 409);
  assert.equal(duplicateProvider.body.error.code, 'CONFLICT');
  assert.match(duplicateProvider.body.error.message, /A provider named 'Provider A' is already registered/);
});

// ---------------------------------------------------------------------------
// Service (listing) input checks
// ---------------------------------------------------------------------------

test('POST /services with an empty object reports the four required listing fields', async () => {
  const res = await ctx.request('POST', '/api/v1/services', { token: tokens.providerA, body: {} });
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.equal(res.body.error.message, 'Request validation failed.');
  assert.deepEqual(errorFields(res), ['provider', 'category', 'price', 'status']);
  assert.equal(errorMessageFor(res, 'price'), 'price is required.');
  assert.equal(errorMessageFor(res, 'status'), 'status is required.');
});

test('POST /services rejects a negative price (constraint violation)', async () => {
  const res = await expectValidationError(
    'POST',
    '/api/v1/services',
    {
      token: tokens.providerA,
      body: { provider: 'Provider A', category: 'Electronics', price: -10, status: 'open' },
    },
    { field: 'price', message: 'price must be between 1 and 10000 (received -10).' }
  );
  assert.equal(res.body.error.message, 'Request validation failed.');
});

test('POST /services enforces the price range, decimal places and number type', async () => {
  const valid = { provider: 'Provider A', category: 'Electronics', status: 'open' };
  const cases = [
    { price: 0, message: /between 1 and 10000 \(received 0\)/ },
    { price: 10001, message: /between 1 and 10000 \(received 10001\)/ },
    { price: 10.999, message: /at most 2 decimal places \(received 10\.999\)/ },
    { price: '350', message: /price must be a number \(received string\)/ },
    { price: null, message: /price must be a number \(received null\)/ },
  ];
  for (const item of cases) {
    // eslint-disable-next-line no-await-in-loop
    await expectValidationError(
      'POST',
      '/api/v1/services',
      { token: tokens.providerA, body: { ...valid, price: item.price } },
      { field: 'price', message: item.message }
    );
  }
});

test('POST /services rejects an invalid status, empty category and non-string provider', async () => {
  await expectValidationError(
    'POST',
    '/api/v1/services',
    {
      token: tokens.providerA,
      body: { provider: 'Provider A', category: 'Electronics', price: 100, status: 'archived' },
    },
    { field: 'status', message: 'status must be one of: open, pending, closed.' }
  );

  await expectValidationError(
    'POST',
    '/api/v1/services',
    { token: tokens.providerA, body: { provider: 'Provider A', category: '   ', price: 100, status: 'open' } },
    { field: 'category', message: 'category must not be empty.' }
  );

  await expectValidationError(
    'POST',
    '/api/v1/services',
    { token: tokens.providerA, body: { provider: 'Provider A', category: 'A', price: 100, status: 'open' } },
    { field: 'category', message: /at least 2 characters \(received 1\)/ }
  );

  await expectValidationError(
    'POST',
    '/api/v1/services',
    { token: tokens.providerA, body: { provider: 123, category: 'Electronics', price: 100, status: 'open' } },
    { field: 'provider', message: /provider must be a string \(received number\)/ }
  );
});

test('POST /services rejects unknown fields and malformed listing_id values', async () => {
  await expectValidationError(
    'POST',
    '/api/v1/services',
    {
      token: tokens.providerA,
      body: { provider: 'Provider A', category: 'Electronics', price: 100, status: 'open', owner: 'me' },
    },
    { field: 'owner', message: "Unknown field 'owner'. Allowed fields: listing_id, provider, category, price, status." }
  );

  await expectValidationError(
    'POST',
    '/api/v1/services',
    {
      token: tokens.providerA,
      body: { listing_id: 'ITEM-1', provider: 'Provider A', category: 'Electronics', price: 100, status: 'open' },
    },
    { field: 'listing_id', message: /listing_id must match LISTING-0000/ }
  );

  await expectValidationError(
    'POST',
    '/api/v1/services',
    {
      token: tokens.providerA,
      body: { listing_id: 'LISTING-12', provider: 'Provider A', category: 'Electronics', price: 100, status: 'open' },
    },
    { field: 'listing_id', message: /listing_id must match LISTING-0000/ }
  );
});

test('POST /services rejects a duplicate listing_id with 409 CONFLICT', async () => {
  const res = await ctx.request('POST', '/api/v1/services', {
    token: tokens.providerA,
    body: {
      listing_id: 'LISTING-0001',
      provider: 'Provider A',
      category: 'Electronics',
      price: 100,
      status: 'open',
    },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CONFLICT');
  assert.equal(res.body.error.message, "Service listing 'LISTING-0001' already exists.");
});

test('POST /services rejects a provider that is not a registered provider account', async () => {
  const res = await expectValidationError(
    'POST',
    '/api/v1/services',
    {
      token: tokens.admin,
      body: { provider: 'Provider Z', category: 'Electronics', price: 100, status: 'open' },
    },
    { field: 'provider' }
  );
  assert.match(
    errorMessageFor(res, 'provider'),
    /provider must reference a registered provider account\. Registered providers: Provider A, Provider B, Provider C, Provider D\./
  );
});

test('POST /services accepts valid boundary values (price 1, 12.5 and 10000) and auto-assigns LISTING-0025..0027', async () => {
  const valid = { provider: 'Provider A', category: 'Electronics', status: 'open' };
  const prices = [1, 12.5, 10000];
  const created = [];
  for (const price of prices) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ctx.request('POST', '/api/v1/services', { token: tokens.providerA, body: { ...valid, price } });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.data.price, price);
    assert.equal(res.body.data.status, 'open');
    assert.equal(res.headers.get('location'), `/api/v1/services/${res.body.data.listing_id}`);
    created.push(res.body.data.listing_id);
  }
  assert.deepEqual(created, ['LISTING-0025', 'LISTING-0026', 'LISTING-0027']);
});

// ---------------------------------------------------------------------------
// Update / booking / user input checks
// ---------------------------------------------------------------------------

test('PATCH /services/:id rejects an empty body, immutable listing_id and invalid values', async () => {
  const empty = await expectValidationError(
    'PATCH',
    '/api/v1/services/LISTING-0008',
    { token: tokens.providerA, body: {} },
    { field: '_body', message: 'At least one updatable field is required: provider, category, price, status.' }
  );
  assert.equal(empty.status, 400);

  await expectValidationError(
    'PATCH',
    '/api/v1/services/LISTING-0008',
    { token: tokens.providerA, body: { listing_id: 'LISTING-9999' } },
    { field: 'listing_id', message: "Unknown field 'listing_id'. Allowed fields: provider, category, price, status." }
  );

  await expectValidationError(
    'PATCH',
    '/api/v1/services/LISTING-0008',
    { token: tokens.providerA, body: { price: -5 } },
    { field: 'price', message: /between 1 and 10000/ }
  );

  await expectValidationError(
    'PATCH',
    '/api/v1/services/not-a-listing',
    { token: tokens.providerA, body: { price: 50 } },
    { field: 'listing_id', message: /listing_id must match LISTING-0000/ }
  );
});

test('POST /bookings rejects missing, malformed and non-string listing_id values', async () => {
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: {} },
    { field: 'listing_id', message: 'listing_id is required.' }
  );
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: { listing_id: 'abc' } },
    { field: 'listing_id', message: /listing_id must match LISTING-0000/ }
  );
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: { listing_id: 123 } },
    { field: 'listing_id', message: /listing_id must be a string \(received number\)/ }
  );
});

test('POST /bookings validates the optional note and rejects unknown fields such as status', async () => {
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: { listing_id: 'LISTING-0001', note: 'x'.repeat(501) } },
    { field: 'note', message: /at most 500 characters \(received 501\)/ }
  );
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: { listing_id: 'LISTING-0001', note: '   ' } },
    { field: 'note', message: 'note must not be empty.' }
  );
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: { listing_id: 'LISTING-0001', note: 42 } },
    { field: 'note', message: /note must be a string \(received number\)/ }
  );
  await expectValidationError(
    'POST',
    '/api/v1/bookings',
    { token: tokens.customerOne, body: { listing_id: 'LISTING-0001', status: 'confirmed' } },
    { field: 'status', message: "Unknown field 'status'. Allowed fields: listing_id, note." }
  );
});

test('PATCH /bookings/:id requires status to be one of the five documented values', async () => {
  await expectValidationError(
    'PATCH',
    '/api/v1/bookings/BOOKING-0001',
    { token: tokens.customerOne, body: { status: 'done' } },
    { field: 'status', message: 'status must be one of: pending, confirmed, rejected, cancelled, completed.' }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/bookings/BOOKING-0001',
    { token: tokens.customerOne, body: {} },
    { field: 'status', message: 'status is required.' }
  );
});

test('PATCH /users/:id validates names, passwords, roles and unknown fields', async () => {
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: {} },
    { field: '_body', message: 'At least one updatable field is required: name, password, role, provider_name.' }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: { name: 'A' } },
    { field: 'name', message: /at least 2 characters/ }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: { name: 'Line\nBreak' } },
    { field: 'name', message: 'name must not contain control characters.' }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: { password: 'short1' } },
    { field: 'password', message: /at least 8 characters/ }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: { password: 'onlyletters' } },
    { field: 'password', message: /at least one letter and one number/ }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: { role: 'superuser' } },
    { field: 'role', message: 'role must be one of: customer, provider, admin.' }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/USR-0005',
    { token: tokens.customerOne, body: { nickname: 'ace' } },
    { field: 'nickname', message: "Unknown field 'nickname'. Allowed fields: name, password, role, provider_name." }
  );
  await expectValidationError(
    'PATCH',
    '/api/v1/users/not-a-user',
    { token: tokens.customerOne, body: { name: 'Valid Name' } },
    { field: 'user_id', message: /user_id must match USR-0000/ }
  );
});
