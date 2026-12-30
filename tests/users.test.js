'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer, ACCOUNTS, PRACTICE_PASSWORD } = require('./helpers');

let ctx;
let tokens;

before(async () => {
  ctx = await startTestServer();
  tokens = await ctx.tokens();
});

after(async () => {
  await ctx.close();
});

async function register(body) {
  return ctx.request('POST', '/api/v1/auth/register', { body });
}

// ---------------------------------------------------------------------------
// Reading users
// ---------------------------------------------------------------------------

test('GET /users is admin-only: customers and providers receive 403', async () => {
  const asCustomer = await ctx.request('GET', '/api/v1/users', { token: tokens.customerOne });
  assert.equal(asCustomer.status, 403);
  assert.equal(asCustomer.body.error.code, 'FORBIDDEN');
  assert.equal(asCustomer.body.error.message, 'This action requires one of the following roles: admin.');

  const asProvider = await ctx.request('GET', '/api/v1/users', { token: tokens.providerA });
  assert.equal(asProvider.status, 403);
  assert.equal(asProvider.body.error.code, 'FORBIDDEN');
});

test('GET /users as admin lists the six synthetic accounts without any password data', async () => {
  const res = await ctx.request('GET', '/api/v1/users', { token: tokens.admin });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 6);
  assert.deepEqual(res.body.meta, { page: 1, limit: 10, total: 6, total_pages: 1 });
  assert.deepEqual(
    res.body.data.map((user) => user.user_id),
    ['USR-0001', 'USR-0002', 'USR-0003', 'USR-0004', 'USR-0005', 'USR-0006']
  );
  for (const user of res.body.data) {
    assert.deepEqual(Object.keys(user).sort(), [
      'created_at',
      'email',
      'name',
      'provider_name',
      'role',
      'updated_at',
      'user_id',
    ]);
  }
  assert.ok(!res.text.includes('password_hash'));
  assert.ok(!res.text.includes('password_salt'));
  assert.ok(!res.text.includes(PRACTICE_PASSWORD));
});

test('GET /users supports the role filter, pagination and rejects invalid query values', async () => {
  const providers = await ctx.request('GET', '/api/v1/users?role=provider&limit=50', { token: tokens.admin });
  assert.equal(providers.status, 200);
  assert.deepEqual(
    providers.body.data.map((user) => user.provider_name),
    ['Provider A', 'Provider B', 'Provider C']
  );

  const page = await ctx.request('GET', '/api/v1/users?limit=2&page=3', { token: tokens.admin });
  assert.equal(page.status, 200);
  assert.equal(page.body.data.length, 2);
  assert.deepEqual(page.body.meta, { page: 3, limit: 2, total: 6, total_pages: 3 });

  const badRole = await ctx.request('GET', '/api/v1/users?role=reviewer', { token: tokens.admin });
  assert.equal(badRole.status, 400);
  assert.equal(badRole.body.error.details[0].field, 'role');
  assert.equal(badRole.body.error.details[0].message, 'role must be one of: customer, provider, admin.');

  const badLimit = await ctx.request('GET', '/api/v1/users?limit=100', { token: tokens.admin });
  assert.equal(badLimit.status, 400);
  assert.equal(badLimit.body.error.details[0].field, 'limit');
});

test('GET /users/:id allows only the user themself or an admin', async () => {
  const self = await ctx.request('GET', '/api/v1/users/USR-0005', { token: tokens.customerOne });
  assert.equal(self.status, 200);
  assert.equal(self.body.data.email, ACCOUNTS.customerOne);

  const otherCustomer = await ctx.request('GET', '/api/v1/users/USR-0005', { token: tokens.customerTwo });
  assert.equal(otherCustomer.status, 403);
  assert.equal(otherCustomer.body.error.code, 'FORBIDDEN');
  assert.equal(otherCustomer.body.error.message, 'You can only view your own user profile.');

  const admin = await ctx.request('GET', '/api/v1/users/USR-0002', { token: tokens.admin });
  assert.equal(admin.status, 200);
  assert.equal(admin.body.data.provider_name, 'Provider A');

  const missing = await ctx.request('GET', '/api/v1/users/USR-9999', { token: tokens.admin });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'NOT_FOUND');

  const malformed = await ctx.request('GET', '/api/v1/users/abc', { token: tokens.admin });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.details[0].field, 'user_id');
});

// ---------------------------------------------------------------------------
// Self-service updates and privilege-escalation attempts
// ---------------------------------------------------------------------------

test('a user can update their own name and password; the new password then works for login', async () => {
  const rename = await ctx.request('PATCH', '/api/v1/users/USR-0005', {
    token: tokens.customerOne,
    body: { name: 'Practice Customer One Updated' },
  });
  assert.equal(rename.status, 200);
  assert.equal(rename.body.data.name, 'Practice Customer One Updated');

  const newPassword = 'NewPracticePass!456';
  const changed = await ctx.request('PATCH', '/api/v1/users/USR-0005', {
    token: tokens.customerOne,
    body: { password: newPassword },
  });
  assert.equal(changed.status, 200);
  assert.ok(!changed.text.includes('password_hash'));

  const oldLogin = await ctx.request('POST', '/api/v1/auth/login', {
    body: { email: ACCOUNTS.customerOne, password: PRACTICE_PASSWORD },
  });
  assert.equal(oldLogin.status, 401);

  const newLogin = await ctx.request('POST', '/api/v1/auth/login', {
    body: { email: ACCOUNTS.customerOne, password: newPassword },
  });
  assert.equal(newLogin.status, 200);
  assert.equal(newLogin.body.data.user.name, 'Practice Customer One Updated');
});

test('a customer cannot update another user profile', async () => {
  const res = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.customerOne,
    body: { name: 'Hijacked Name' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
  assert.equal(res.body.error.message, 'You can only update your own user profile.');
});

test('a customer cannot promote themself or set a provider_name (403)', async () => {
  const promote = await ctx.request('PATCH', '/api/v1/users/USR-0005', {
    token: tokens.customerOne,
    body: { role: 'admin' },
  });
  assert.equal(promote.status, 403);
  assert.equal(promote.body.error.code, 'FORBIDDEN');
  assert.equal(promote.body.error.message, 'Only admins can change role or provider_name.');

  const providerName = await ctx.request('PATCH', '/api/v1/users/USR-0005', {
    token: tokens.customerOne,
    body: { provider_name: 'Provider A' },
  });
  assert.equal(providerName.status, 403);

  const me = await ctx.request('GET', '/api/v1/auth/me', { token: tokens.customerOne });
  assert.equal(me.body.data.role, 'customer');
  assert.equal(me.body.data.provider_name, null);
});

test('even a provider cannot change their own provider_name (admins only)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/users/USR-0002', {
    token: tokens.providerA,
    body: { provider_name: 'Provider Alpha' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.message, 'Only admins can change role or provider_name.');
});

// ---------------------------------------------------------------------------
// Admin user-management rules
// ---------------------------------------------------------------------------

test('an admin cannot change their own role (409) and the last admin always remains', async () => {
  const res = await ctx.request('PATCH', '/api/v1/users/USR-0001', {
    token: tokens.admin,
    body: { role: 'customer' },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CONFLICT');
  assert.equal(res.body.error.message, 'Admins cannot change their own role.');

  const me = await ctx.request('GET', '/api/v1/auth/me', { token: tokens.admin });
  assert.equal(me.body.data.role, 'admin');
});

test('an admin cannot demote or rename a provider that still owns listings', async () => {
  const demote = await ctx.request('PATCH', '/api/v1/users/USR-0002', {
    token: tokens.admin,
    body: { role: 'customer' },
  });
  assert.equal(demote.status, 409);
  assert.equal(demote.body.error.code, 'CONFLICT');
  assert.match(
    demote.body.error.message,
    /^Cannot change role: provider 'Provider A' still owns or is referenced by 4 service listing\(s\) and 0 booking record\(s\)\.$/
  );

  const rename = await ctx.request('PATCH', '/api/v1/users/USR-0002', {
    token: tokens.admin,
    body: { provider_name: 'Provider Alpha' },
  });
  assert.equal(rename.status, 409);
  assert.match(rename.body.error.message, /^provider_name cannot be changed while provider 'Provider A'/);

  const check = await ctx.request('GET', '/api/v1/users/USR-0002', { token: tokens.admin });
  assert.equal(check.body.data.role, 'provider');
  assert.equal(check.body.data.provider_name, 'Provider A');
});

test('admin role and provider_name changes follow the documented rules', async () => {
  // Missing provider_name when promoting.
  const missingName = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { role: 'provider' },
  });
  assert.equal(missingName.status, 400);
  assert.equal(missingName.body.error.details[0].field, 'provider_name');
  assert.equal(missingName.body.error.details[0].message, 'provider_name is required when assigning the provider role.');

  // provider_name supplied while the resulting role is not provider.
  const wrongRole = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { role: 'customer', provider_name: 'Provider X' },
  });
  assert.equal(wrongRole.status, 400);
  assert.equal(wrongRole.body.error.details[0].message, 'provider_name is only allowed for users with the provider role.');

  // Duplicate provider_name (case-insensitive).
  const duplicate = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { role: 'provider', provider_name: 'provider a' },
  });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error.message, "A provider named 'Provider A' is already registered.");

  // Valid promotion.
  const promoted = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { role: 'provider', provider_name: 'Provider D' },
  });
  assert.equal(promoted.status, 200, promoted.text);
  assert.equal(promoted.body.data.role, 'provider');
  assert.equal(promoted.body.data.provider_name, 'Provider D');

  // The new provider can create a listing under the new provider name.
  const created = await ctx.request('POST', '/api/v1/services', {
    token: tokens.customerTwo,
    body: { provider: 'Provider D', category: 'Home', price: 80, status: 'open' },
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.data.provider, 'Provider D');
  assert.equal(created.body.data.listing_id, 'LISTING-0025');

  // With a listing attached, demotion is now blocked (409)...
  const blockedDemotion = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { role: 'customer' },
  });
  assert.equal(blockedDemotion.status, 409);
  assert.match(blockedDemotion.body.error.message, /still owns or is referenced by 1 service listing/);

  // ...and after the listing is removed, demotion clears provider_name.
  const removed = await ctx.request('DELETE', '/api/v1/services/LISTING-0025', { token: tokens.customerTwo });
  assert.equal(removed.status, 204);

  const demoted = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { role: 'customer' },
  });
  assert.equal(demoted.status, 200);
  assert.equal(demoted.body.data.role, 'customer');
  assert.equal(demoted.body.data.provider_name, null);
});

test('a fresh customer can be promoted to admin and then deleted by another admin; the deleted token stops working', async () => {
  const created = await register({
    name: 'Practice Temporary Admin',
    email: 'temp.admin@example.test',
    password: 'Password123',
    role: 'customer',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.user.user_id, 'USR-0007');
  const tempToken = created.body.data.token;

  const promoted = await ctx.request('PATCH', '/api/v1/users/USR-0007', {
    token: tokens.admin,
    body: { role: 'admin' },
  });
  assert.equal(promoted.status, 200);
  assert.equal(promoted.body.data.role, 'admin');

  // The promoted admin can list users.
  const list = await ctx.request('GET', '/api/v1/users', { token: tempToken });
  assert.equal(list.status, 200);
  assert.equal(list.body.meta.total, 7);

  const deleted = await ctx.request('DELETE', '/api/v1/users/USR-0007', { token: tokens.admin });
  assert.equal(deleted.status, 204);
  assert.equal(deleted.text, '');

  // The deleted account's token is no longer accepted because users are reloaded on every request.
  const afterDelete = await ctx.request('GET', '/api/v1/auth/me', { token: tempToken });
  assert.equal(afterDelete.status, 401);
  assert.equal(afterDelete.body.error.code, 'INVALID_TOKEN');

  const missing = await ctx.request('GET', '/api/v1/users/USR-0007', { token: tokens.admin });
  assert.equal(missing.status, 404);
});

test('an admin cannot delete their own account or a provider that still owns listings', async () => {
  const self = await ctx.request('DELETE', '/api/v1/users/USR-0001', { token: tokens.admin });
  assert.equal(self.status, 409);
  assert.equal(self.body.error.code, 'CONFLICT');
  assert.equal(self.body.error.message, 'Admins cannot delete their own account.');

  const provider = await ctx.request('DELETE', '/api/v1/users/USR-0002', { token: tokens.admin });
  assert.equal(provider.status, 409);
  assert.match(provider.body.error.message, /^Cannot delete user: provider 'Provider A' still owns 4 service listing\(s\)\.$/);
});

test('an admin cannot delete a customer that is referenced by booking records', async () => {
  const created = await register({
    name: 'Practice Booking Customer',
    email: 'booking.customer@example.test',
    password: 'Password123',
    role: 'customer',
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.data.user.user_id, 'USR-0008');
  const customerToken = created.body.data.token;

  const booking = await ctx.request('POST', '/api/v1/bookings', {
    token: customerToken,
    body: { listing_id: 'LISTING-0001', note: 'Booking used to verify delete protection.' },
  });
  assert.equal(booking.status, 201, booking.text);
  assert.equal(booking.body.data.booking_id, 'BOOKING-0001');

  const blocked = await ctx.request('DELETE', '/api/v1/users/USR-0008', { token: tokens.admin });
  assert.equal(blocked.status, 409);
  assert.match(blocked.body.error.message, /^Cannot delete user: 1 booking record\(s\) reference this customer/);

  const stillThere = await ctx.request('GET', '/api/v1/users/USR-0008', { token: tokens.admin });
  assert.equal(stillThere.status, 200);
});

test('an admin can rename and delete a provider account that has no listings or bookings', async () => {
  const created = await register({
    name: 'Practice Provider E',
    email: 'provider.e@example.test',
    password: 'Password123',
    role: 'provider',
    provider_name: 'Provider E',
  });
  assert.equal(created.status, 201);
  const providerId = created.body.data.user.user_id;

  const renamed = await ctx.request('PATCH', `/api/v1/users/${providerId}`, {
    token: tokens.admin,
    body: { provider_name: 'Provider Echo' },
  });
  assert.equal(renamed.status, 200);
  assert.equal(renamed.body.data.provider_name, 'Provider Echo');

  const clash = await ctx.request('PATCH', `/api/v1/users/${providerId}`, {
    token: tokens.admin,
    body: { provider_name: 'Provider B' },
  });
  assert.equal(clash.status, 409);

  const deleted = await ctx.request('DELETE', `/api/v1/users/${providerId}`, { token: tokens.admin });
  assert.equal(deleted.status, 204);

  const missing = await ctx.request('GET', `/api/v1/users/${providerId}`, { token: tokens.admin });
  assert.equal(missing.status, 404);
});

test('an admin can delete a fresh customer account that has no references', async () => {
  const created = await register({
    name: 'Practice Disposable Customer',
    email: 'disposable@example.test',
    password: 'Password123',
    role: 'customer',
  });
  assert.equal(created.status, 201);
  const deleted = await ctx.request('DELETE', `/api/v1/users/${created.body.data.user.user_id}`, {
    token: tokens.admin,
  });
  assert.equal(deleted.status, 204);
});

test('an admin can edit another user name, and the change is visible to that user', async () => {
  const res = await ctx.request('PATCH', '/api/v1/users/USR-0006', {
    token: tokens.admin,
    body: { name: 'Practice Customer Two (Admin Edit)' },
  });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.name, 'Practice Customer Two (Admin Edit)');
  const me = await ctx.request('GET', '/api/v1/auth/me', { token: tokens.customerTwo });
  assert.equal(me.body.data.name, 'Practice Customer Two (Admin Edit)');
});
