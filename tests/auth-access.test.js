'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { startTestServer, ACCOUNTS, PRACTICE_PASSWORD, TEST_JWT_SECRET } = require('./helpers');

let ctx;
let tokens;

function signCustomToken(claims, options = {}) {
  return jwt.sign(claims, options.secret || ctx.config.jwtSecret, {
    algorithm: options.algorithm || 'HS256',
    subject: options.subject || 'USR-0005',
    issuer: ctx.config.jwtIssuer,
    audience: ctx.config.jwtAudience,
    expiresIn: options.expiresIn || '1h',
  });
}

before(async () => {
  ctx = await startTestServer();
  tokens = await ctx.tokens();
});

after(async () => {
  await ctx.close();
});

// ---------------------------------------------------------------------------
// Authentication
// ---------------------------------------------------------------------------

test('every seeded practice account can log in and receives a token with a public profile', async () => {
  const expectedRoles = {
    admin: 'admin',
    providerA: 'provider',
    providerB: 'provider',
    providerC: 'provider',
    customerOne: 'customer',
    customerTwo: 'customer',
  };
  for (const [key, email] of Object.entries(ACCOUNTS)) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ctx.request('POST', '/api/v1/auth/login', {
      body: { email, password: PRACTICE_PASSWORD },
    });
    assert.equal(res.status, 200, `${email}: ${res.text}`);
    assert.equal(res.body.data.user.role, expectedRoles[key]);
    assert.equal(res.body.data.token_type, 'Bearer');
    assert.equal(res.body.data.expires_in, '1h');
    assert.match(res.body.data.token, /^eyJ/);
    assert.ok(!res.text.includes('password_hash'));
    assert.ok(!res.text.includes('password_salt'));
  }
});

test('login normalises email case/whitespace and returns a token that identifies the user', async () => {
  const res = await ctx.request('POST', '/api/v1/auth/login', {
    body: { email: '  CUSTOMER.ONE@Example.TEST  ', password: PRACTICE_PASSWORD },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.user.user_id, 'USR-0005');
  assert.equal(res.body.data.user.email, 'customer.one@example.test');

  const decoded = jwt.verify(res.body.data.token, TEST_JWT_SECRET, {
    algorithms: ['HS256'],
    issuer: ctx.config.jwtIssuer,
    audience: ctx.config.jwtAudience,
  });
  assert.equal(decoded.sub, 'USR-0005');
  assert.equal(decoded.role, undefined, 'The token should carry only the subject; roles are read from the datastore.');
});

test('wrong password and unknown email both return the same generic 401', async () => {
  const wrongPassword = await ctx.request('POST', '/api/v1/auth/login', {
    body: { email: ACCOUNTS.customerOne, password: 'WrongPassword123' },
  });
  assert.equal(wrongPassword.status, 401);
  assert.equal(wrongPassword.body.error.code, 'INVALID_CREDENTIALS');
  assert.equal(wrongPassword.body.error.message, 'Invalid email or password.');

  const unknownEmail = await ctx.request('POST', '/api/v1/auth/login', {
    body: { email: 'nobody@example.test', password: PRACTICE_PASSWORD },
  });
  assert.equal(unknownEmail.status, 401);
  assert.equal(unknownEmail.body.error.code, 'INVALID_CREDENTIALS');
  assert.equal(unknownEmail.body.error.message, 'Invalid email or password.');
});

test('GET /auth/me returns the caller profile with a valid token and 401 without one', async () => {
  const ok = await ctx.request('GET', '/api/v1/auth/me', { token: tokens.customerOne });
  assert.equal(ok.status, 200);
  assert.deepEqual(
    { user_id: ok.body.data.user_id, email: ok.body.data.email, role: ok.body.data.role },
    { user_id: 'USR-0005', email: ACCOUNTS.customerOne, role: 'customer' }
  );

  const missing = await ctx.request('GET', '/api/v1/auth/me');
  assert.equal(missing.status, 401);
  assert.equal(missing.body.error.code, 'AUTH_REQUIRED');
  assert.equal(missing.headers.get('www-authenticate'), 'Bearer');
});

test('malformed Authorization headers are rejected with 401 AUTH_REQUIRED', async () => {
  const wrongScheme = await ctx.request('GET', '/api/v1/auth/me', {
    headers: { Authorization: `Token ${tokens.customerOne}` },
  });
  assert.equal(wrongScheme.status, 401);
  assert.equal(wrongScheme.body.error.code, 'AUTH_REQUIRED');
  assert.match(wrongScheme.body.error.message, /Authorization header must use the format 'Bearer <token>'/);

  const missingToken = await ctx.request('GET', '/api/v1/auth/me', { headers: { Authorization: 'Bearer' } });
  assert.equal(missingToken.status, 401);
  assert.equal(missingToken.body.error.code, 'AUTH_REQUIRED');

  const extraParts = await ctx.request('GET', '/api/v1/auth/me', {
    headers: { Authorization: `Bearer ${tokens.customerOne} extra` },
  });
  assert.equal(extraParts.status, 401);
  assert.equal(extraParts.body.error.code, 'AUTH_REQUIRED');
});

test('a tampered token is rejected with 401 INVALID_TOKEN', async () => {
  const tampered = `${tokens.customerOne.slice(0, -1)}${tokens.customerOne.endsWith('a') ? 'b' : 'a'}`;
  const res = await ctx.request('GET', '/api/v1/auth/me', { token: tampered });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_TOKEN');
  assert.equal(res.body.error.message, 'Access token is invalid or has expired.');
});

test('tokens signed with a different secret or a different algorithm are rejected', async () => {
  const wrongSecret = await ctx.request('GET', '/api/v1/auth/me', {
    token: signCustomToken({}, { secret: 'some-other-secret-0123456789abcdef0123456789' }),
  });
  assert.equal(wrongSecret.status, 401);
  assert.equal(wrongSecret.body.error.code, 'INVALID_TOKEN');

  const wrongAlgorithm = await ctx.request('GET', '/api/v1/auth/me', {
    token: signCustomToken({}, { algorithm: 'HS384' }),
  });
  assert.equal(wrongAlgorithm.status, 401);
  assert.equal(wrongAlgorithm.body.error.code, 'INVALID_TOKEN');
});

test('an expired token is rejected with 401 INVALID_TOKEN', async () => {
  const expired = signCustomToken({}, { expiresIn: -10 });
  const res = await ctx.request('GET', '/api/v1/auth/me', { token: expired });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_TOKEN');
});

test('a validly signed token for a user that does not exist is rejected', async () => {
  const ghost = signCustomToken({}, { subject: 'USR-9999' });
  const res = await ctx.request('GET', '/api/v1/auth/me', { token: ghost });
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'INVALID_TOKEN');
});

test('a token issued at registration works immediately', async () => {
  const registered = await ctx.request('POST', '/api/v1/auth/register', {
    body: {
      name: 'Practice Customer Three',
      email: 'customer.three@example.test',
      password: 'Password123',
      role: 'customer',
    },
  });
  assert.equal(registered.status, 201);
  const me = await ctx.request('GET', '/api/v1/auth/me', { token: registered.body.data.token });
  assert.equal(me.status, 200);
  assert.equal(me.body.data.name, 'Practice Customer Three');
  assert.equal(me.body.data.role, 'customer');
});

test('protected routes return 401 when no token is supplied', async () => {
  const requests = [
    ['POST', '/api/v1/services', { body: {} }],
    ['PATCH', '/api/v1/services/LISTING-0008', { body: { price: 10 } }],
    ['DELETE', '/api/v1/services/LISTING-0008', {}],
    ['GET', '/api/v1/bookings', {}],
    ['POST', '/api/v1/bookings', { body: { listing_id: 'LISTING-0001' } }],
    ['GET', '/api/v1/bookings/BOOKING-0001', {}],
    ['PATCH', '/api/v1/bookings/BOOKING-0001', { body: { status: 'cancelled' } }],
    ['GET', '/api/v1/users', {}],
    ['GET', '/api/v1/users/USR-0005', {}],
    ['PATCH', '/api/v1/users/USR-0005', { body: { name: 'Nope' } }],
    ['DELETE', '/api/v1/users/USR-0006', {}],
  ];
  for (const [method, urlPath, options] of requests) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ctx.request(method, urlPath, options);
    assert.equal(res.status, 401, `${method} ${urlPath} should require authentication`);
    assert.equal(res.body.error.code, 'AUTH_REQUIRED');
  }
});

// ---------------------------------------------------------------------------
// Role checks and ownership on services
// ---------------------------------------------------------------------------

test('a customer cannot create, update or delete service listings (403)', async () => {
  const create = await ctx.request('POST', '/api/v1/services', {
    token: tokens.customerOne,
    body: { provider: 'Provider A', category: 'Electronics', price: 100, status: 'open' },
  });
  assert.equal(create.status, 403);
  assert.equal(create.body.error.code, 'FORBIDDEN');
  assert.equal(create.body.error.message, 'This action requires one of the following roles: provider, admin.');

  const update = await ctx.request('PATCH', '/api/v1/services/LISTING-0008', {
    token: tokens.customerOne,
    body: { price: 50 },
  });
  assert.equal(update.status, 403);
  assert.equal(update.body.error.message, 'This action requires one of the following roles: provider, admin.');

  const remove = await ctx.request('DELETE', '/api/v1/services/LISTING-0008', { token: tokens.customerOne });
  assert.equal(remove.status, 403);
  assert.equal(remove.body.error.code, 'FORBIDDEN');

  // The listing is unchanged.
  const check = await ctx.request('GET', '/api/v1/services/LISTING-0008');
  assert.equal(check.body.data.price, 42);
});

test('a provider cannot create a listing for another provider (403)', async () => {
  const res = await ctx.request('POST', '/api/v1/services', {
    token: tokens.providerA,
    body: { provider: 'Provider B', category: 'Electronics', price: 100, status: 'open' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
  assert.equal(res.body.error.message, "Providers can only create listings for their own provider account ('Provider A').");
});

test('a provider creates a listing for their own account: 201, canonical provider name, auto ID LISTING-0025', async () => {
  const res = await ctx.request('POST', '/api/v1/services', {
    token: tokens.providerA,
    body: { provider: 'provider a', category: 'Office', price: 199.99, status: 'open' },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.data.listing_id, 'LISTING-0025');
  assert.equal(res.body.data.provider, 'Provider A');
  assert.equal(res.body.data.category, 'Office');
  assert.equal(res.body.data.price, 199.99);
  assert.equal(res.headers.get('location'), '/api/v1/services/LISTING-0025');

  const fetched = await ctx.request('GET', '/api/v1/services/LISTING-0025');
  assert.equal(fetched.status, 200);
  assert.deepEqual(fetched.body.data, res.body.data);
});

test('an admin may create a listing for any registered provider and supply an explicit listing_id', async () => {
  const res = await ctx.request('POST', '/api/v1/services', {
    token: tokens.admin,
    body: {
      listing_id: 'LISTING-0100',
      provider: 'Provider C',
      category: 'Accessories',
      price: 75,
      status: 'open',
    },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.data.listing_id, 'LISTING-0100');
  assert.equal(res.body.data.provider, 'Provider C');

  // The numeric counter moved to 100, so the next auto-assigned identifier is LISTING-0101.
  const next = await ctx.request('POST', '/api/v1/services', {
    token: tokens.providerA,
    body: { provider: 'Provider A', category: 'Office', price: 20, status: 'open' },
  });
  assert.equal(next.status, 201);
  assert.equal(next.body.data.listing_id, 'LISTING-0101');
});

test('a provider cannot modify or delete a listing owned by another provider (403)', async () => {
  // LISTING-0008 belongs to Provider A.
  const update = await ctx.request('PATCH', '/api/v1/services/LISTING-0008', {
    token: tokens.providerB,
    body: { price: 1 },
  });
  assert.equal(update.status, 403);
  assert.equal(update.body.error.code, 'FORBIDDEN');
  assert.equal(update.body.error.message, 'Only the provider that owns this listing or an admin can modify it.');

  const remove = await ctx.request('DELETE', '/api/v1/services/LISTING-0008', { token: tokens.providerB });
  assert.equal(remove.status, 403);
  assert.equal(remove.body.error.message, 'Only the provider that owns this listing or an admin can delete it.');

  const check = await ctx.request('GET', '/api/v1/services/LISTING-0008');
  assert.equal(check.body.data.price, 42);
  assert.equal(check.body.data.status, 'open');
});

test('the owning provider can update their listing (200) and changes persist', async () => {
  const res = await ctx.request('PATCH', '/api/v1/services/LISTING-0008', {
    token: tokens.providerA,
    body: { price: 50, category: 'Home & Garden', status: 'pending' },
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.listing_id, 'LISTING-0008');
  assert.equal(res.body.data.provider, 'Provider A');
  assert.equal(res.body.data.price, 50);
  assert.equal(res.body.data.category, 'Home & Garden');
  assert.equal(res.body.data.status, 'pending');
  assert.ok(Date.parse(res.body.data.updated_at) >= Date.parse(res.body.data.created_at));

  const check = await ctx.request('GET', '/api/v1/services/LISTING-0008');
  assert.equal(check.body.data.price, 50);
  assert.equal(check.body.data.status, 'pending');
});

test('an admin can update or delete any listing regardless of owner', async () => {
  // LISTING-0011 belongs to Provider A and is closed.
  const update = await ctx.request('PATCH', '/api/v1/services/LISTING-0011', {
    token: tokens.admin,
    body: { status: 'open' },
  });
  assert.equal(update.status, 200, update.text);
  assert.equal(update.body.data.status, 'open');
  assert.equal(update.body.data.provider, 'Provider A');

  // LISTING-0021 belongs to Provider A and has no bookings.
  const remove = await ctx.request('DELETE', '/api/v1/services/LISTING-0021', { token: tokens.admin });
  assert.equal(remove.status, 204);
  assert.equal(remove.text, '');

  const missing = await ctx.request('GET', '/api/v1/services/LISTING-0021');
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'NOT_FOUND');

  const removeAgain = await ctx.request('DELETE', '/api/v1/services/LISTING-0021', { token: tokens.admin });
  assert.equal(removeAgain.status, 404);
});

test('a provider cannot reassign their listing to another provider, but an admin can', async () => {
  // LISTING-0019 belongs to Provider A.
  const hijack = await ctx.request('PATCH', '/api/v1/services/LISTING-0019', {
    token: tokens.providerA,
    body: { provider: 'Provider B' },
  });
  assert.equal(hijack.status, 403);
  assert.equal(hijack.body.error.code, 'FORBIDDEN');
  assert.equal(hijack.body.error.message, 'Providers cannot reassign a listing to another provider.');

  // Sending your own provider name (any casing) is accepted and canonicalised.
  const sameOwner = await ctx.request('PATCH', '/api/v1/services/LISTING-0019', {
    token: tokens.providerA,
    body: { provider: 'provider a' },
  });
  assert.equal(sameOwner.status, 200);
  assert.equal(sameOwner.body.data.provider, 'Provider A');

  const reassign = await ctx.request('PATCH', '/api/v1/services/LISTING-0019', {
    token: tokens.admin,
    body: { provider: 'Provider B' },
  });
  assert.equal(reassign.status, 200, reassign.text);
  assert.equal(reassign.body.data.provider, 'Provider B');

  // Ownership moved with the listing: Provider A is now forbidden, Provider B is allowed.
  const previousOwner = await ctx.request('PATCH', '/api/v1/services/LISTING-0019', {
    token: tokens.providerA,
    body: { price: 10 },
  });
  assert.equal(previousOwner.status, 403);

  const newOwner = await ctx.request('PATCH', '/api/v1/services/LISTING-0019', {
    token: tokens.providerB,
    body: { price: 344 },
  });
  assert.equal(newOwner.status, 200);
  assert.equal(newOwner.body.data.price, 344);
});

test('updating or deleting a well-formed but unknown listing returns 404', async () => {
  const update = await ctx.request('PATCH', '/api/v1/services/LISTING-9999', {
    token: tokens.admin,
    body: { price: 10 },
  });
  assert.equal(update.status, 404);
  assert.equal(update.body.error.code, 'NOT_FOUND');

  const remove = await ctx.request('DELETE', '/api/v1/services/LISTING-9999', { token: tokens.admin });
  assert.equal(remove.status, 404);

  const malformed = await ctx.request('PATCH', '/api/v1/services/listing-1', {
    token: tokens.admin,
    body: { price: 10 },
  });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.code, 'VALIDATION_ERROR');
});
