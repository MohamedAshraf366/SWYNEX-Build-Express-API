'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { startTestServer } = require('./helpers');

let ctx;
let tokens;

before(async () => {
  ctx = await startTestServer();
  tokens = await ctx.tokens();
});

after(async () => {
  await ctx.close();
});

const NOTE = 'Practice request: please confirm availability for next week.';

// ---------------------------------------------------------------------------
// Creating booking requests
// ---------------------------------------------------------------------------

test('a customer creates a booking for an open listing (201) with a price snapshot and history', async () => {
  const res = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0001', note: NOTE },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.headers.get('location'), '/api/v1/bookings/BOOKING-0001');
  assert.match(res.body.data.booking_id, /^BOOKING-0001$/);

  const booking = res.body.data;
  assert.equal(booking.listing_id, 'LISTING-0001');
  assert.equal(booking.customer_id, 'USR-0005');
  assert.equal(booking.provider, 'Provider C');
  assert.equal(booking.category, 'Electronics');
  assert.equal(booking.price, 352);
  assert.equal(booking.note, NOTE);
  assert.equal(booking.status, 'pending');
  assert.equal(booking.status_history.length, 1);
  assert.deepEqual(Object.keys(booking.status_history[0]).sort(), ['changed_at', 'changed_by', 'status']);
  assert.equal(booking.status_history[0].status, 'pending');
  assert.equal(booking.status_history[0].changed_by, 'USR-0005');
});

test('creating a booking does not mutate the listing', async () => {
  const res = await ctx.request('GET', '/api/v1/services/LISTING-0001');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'open');
  assert.equal(res.body.data.price, 352);
});

test('the same customer cannot open a second active booking for the same listing (409)', async () => {
  const res = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0001', note: 'Second attempt while the first is still pending.' },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CONFLICT');
  assert.equal(res.body.error.message, "You already have an active booking (BOOKING-0001) for listing 'LISTING-0001'.");
});

test('the optional note may be omitted and is stored as null (never silently filled)', async () => {
  const res = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0002' },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.data.booking_id, 'BOOKING-0002');
  assert.equal(res.body.data.note, null);
  assert.equal(res.body.data.price, 331);
  assert.equal(res.body.data.status, 'pending');
});

test('a different customer may book the same listing independently (201)', async () => {
  const res = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerTwo,
    body: { listing_id: 'LISTING-0001', note: 'Second customer request for the same listing.' },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.data.booking_id, 'BOOKING-0003');
  assert.equal(res.body.data.customer_id, 'USR-0006');
  assert.equal(res.body.data.status, 'pending');
});

test('booking a listing that is not open returns 409 with the current status', async () => {
  const pendingListing = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0006' },
  });
  assert.equal(pendingListing.status, 409);
  assert.equal(pendingListing.body.error.code, 'CONFLICT');
  assert.equal(
    pendingListing.body.error.message,
    "Service listing 'LISTING-0006' is not open for bookings (current status: pending)."
  );

  const closedListing = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0011' },
  });
  assert.equal(closedListing.status, 409);
  assert.equal(
    closedListing.body.error.message,
    "Service listing 'LISTING-0011' is not open for bookings (current status: closed)."
  );
});

test('booking a listing that does not exist returns 404', async () => {
  const res = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-9999' },
  });
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.equal(res.body.error.message, "Service listing 'LISTING-9999' was not found.");
});

test('providers and admins cannot create booking requests (403, customers only)', async () => {
  for (const token of [tokens.providerA, tokens.admin]) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ctx.request('POST', '/api/v1/bookings', {
      token,
      body: { listing_id: 'LISTING-0002' },
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.equal(res.body.error.message, 'This action requires one of the following roles: customer.');
  }
});

// ---------------------------------------------------------------------------
// Listing and reading bookings (role scoping)
// ---------------------------------------------------------------------------

test('GET /bookings is scoped by role: customers see only their own bookings', async () => {
  const one = await ctx.request('GET', '/api/v1/bookings', { token: tokens.customerOne });
  assert.equal(one.status, 200);
  assert.deepEqual(
    one.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0001', 'BOOKING-0002']
  );
  assert.deepEqual(one.body.meta, { page: 1, limit: 10, total: 2, total_pages: 1 });

  const two = await ctx.request('GET', '/api/v1/bookings', { token: tokens.customerTwo });
  assert.equal(two.status, 200);
  assert.deepEqual(
    two.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0003']
  );
});

test('GET /bookings is scoped by role: providers see only bookings for their provider account', async () => {
  const providerC = await ctx.request('GET', '/api/v1/bookings', { token: tokens.providerC });
  assert.equal(providerC.status, 200);
  assert.deepEqual(
    providerC.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0001', 'BOOKING-0002', 'BOOKING-0003']
  );

  const providerA = await ctx.request('GET', '/api/v1/bookings', { token: tokens.providerA });
  assert.equal(providerA.status, 200);
  assert.deepEqual(providerA.body.data, []);
  assert.deepEqual(providerA.body.meta, { page: 1, limit: 10, total: 0, total_pages: 0 });
});

test('GET /bookings as admin returns every booking', async () => {
  const res = await ctx.request('GET', '/api/v1/bookings', { token: tokens.admin });
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 3);
  assert.equal(res.body.meta.total, 3);
});

test('GET /bookings supports status/listing_id filters and pagination, and validates them', async () => {
  const byStatus = await ctx.request('GET', '/api/v1/bookings?status=pending', { token: tokens.admin });
  assert.equal(byStatus.status, 200);
  assert.equal(byStatus.body.meta.total, 3);

  const byListing = await ctx.request('GET', '/api/v1/bookings?listing_id=LISTING-0001', {
    token: tokens.admin,
  });
  assert.equal(byListing.status, 200);
  assert.deepEqual(
    byListing.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0001', 'BOOKING-0003']
  );

  const paged = await ctx.request('GET', '/api/v1/bookings?limit=2&page=2', { token: tokens.admin });
  assert.equal(paged.status, 200);
  assert.deepEqual(
    paged.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0003']
  );
  assert.deepEqual(paged.body.meta, { page: 2, limit: 2, total: 3, total_pages: 2 });

  const ownFiltered = await ctx.request('GET', '/api/v1/bookings?status=pending&listing_id=LISTING-0002', {
    token: tokens.customerOne,
  });
  assert.equal(ownFiltered.status, 200);
  assert.deepEqual(
    ownFiltered.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0002']
  );

  const badStatus = await ctx.request('GET', '/api/v1/bookings?status=done', { token: tokens.admin });
  assert.equal(badStatus.status, 400);
  assert.equal(badStatus.body.error.details[0].field, 'status');
  assert.equal(badStatus.body.error.details[0].message, 'status must be one of: pending, confirmed, rejected, cancelled, completed.');

  const badListing = await ctx.request('GET', '/api/v1/bookings?listing_id=abc', { token: tokens.admin });
  assert.equal(badListing.status, 400);
  assert.equal(badListing.body.error.details[0].field, 'listing_id');
});

test('GET /bookings/:id allows the booking customer, its provider and admins only', async () => {
  const allowed = [
    ['customerOne', tokens.customerOne, 200],
    ['providerC', tokens.providerC, 200],
    ['admin', tokens.admin, 200],
  ];
  for (const [label, token, expectedStatus] of allowed) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ctx.request('GET', '/api/v1/bookings/BOOKING-0001', { token });
    assert.equal(res.status, expectedStatus, label);
    assert.equal(res.body.data.booking_id, 'BOOKING-0001');
  }

  const denied = [
    ['customerTwo', tokens.customerTwo, 403],
    ['providerA', tokens.providerA, 403],
  ];
  for (const [label, token, expectedStatus] of denied) {
    // eslint-disable-next-line no-await-in-loop
    const res = await ctx.request('GET', '/api/v1/bookings/BOOKING-0001', { token });
    assert.equal(res.status, expectedStatus, label);
    assert.equal(res.body.error.code, 'FORBIDDEN');
    assert.equal(res.body.error.message, 'You do not have access to this booking.');
  }

  const noToken = await ctx.request('GET', '/api/v1/bookings/BOOKING-0001');
  assert.equal(noToken.status, 401);

  const missing = await ctx.request('GET', '/api/v1/bookings/BOOKING-9999', { token: tokens.admin });
  assert.equal(missing.status, 404);
  assert.equal(missing.body.error.code, 'NOT_FOUND');

  const malformed = await ctx.request('GET', '/api/v1/bookings/abc', { token: tokens.admin });
  assert.equal(malformed.status, 400);
  assert.equal(malformed.body.error.details[0].field, 'booking_id');
});

// ---------------------------------------------------------------------------
// Status workflow, permissions and transitions
// ---------------------------------------------------------------------------

test('a customer cannot confirm, reject or complete their own booking (403)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.customerOne,
    body: { status: 'confirmed' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
  assert.equal(res.body.error.message, "Customers may only cancel their own bookings (requested status 'confirmed').");
});

test('a provider that does not own the booking gets 403', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerA,
    body: { status: 'confirmed' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
  assert.equal(res.body.error.message, 'You can only manage bookings addressed to your own provider account.');
});

test('another customer cannot change the booking status (403)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.customerTwo,
    body: { status: 'cancelled' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.message, 'You can only change the status of your own bookings.');
});

test('an invalid transition pending -> completed returns 409 and lists allowed next statuses', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerC,
    body: { status: 'completed' },
  });
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'CONFLICT');
  assert.equal(
    res.body.error.message,
    "Invalid status transition from 'pending' to 'completed'. Allowed next statuses: confirmed, rejected, cancelled."
  );

  const unchanged = await ctx.request('GET', '/api/v1/bookings/BOOKING-0001', { token: tokens.providerC });
  assert.equal(unchanged.body.data.status, 'pending');
  assert.equal(unchanged.body.data.status_history.length, 1);
});

test('no role can set a booking back to pending (403)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerC,
    body: { status: 'pending' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.code, 'FORBIDDEN');
  assert.equal(res.body.error.message, "Role 'provider' cannot set a booking status to 'pending'.");
});

test('the owning provider confirms a pending booking (200) and the history is appended', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerC,
    body: { status: 'confirmed' },
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.status, 'confirmed');
  assert.equal(res.body.data.status_history.length, 2);
  assert.deepEqual(
    res.body.data.status_history.map((entry) => entry.status),
    ['pending', 'confirmed']
  );
  assert.equal(res.body.data.status_history[1].changed_by, 'USR-0004');
});

test('a customer cannot complete a confirmed booking (403)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.customerOne,
    body: { status: 'completed' },
  });
  assert.equal(res.status, 403);
  assert.equal(res.body.error.message, "Customers may only cancel their own bookings (requested status 'completed').");
});

test('confirming an already confirmed booking is rejected as an invalid transition (409)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerC,
    body: { status: 'confirmed' },
  });
  assert.equal(res.status, 409);
  assert.equal(
    res.body.error.message,
    "Invalid status transition from 'confirmed' to 'confirmed'. Allowed next statuses: completed, cancelled."
  );
});

test('the owning provider completes a confirmed booking (200)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerC,
    body: { status: 'completed' },
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.status, 'completed');
  assert.deepEqual(
    res.body.data.status_history.map((entry) => entry.status),
    ['pending', 'confirmed', 'completed']
  );
});

test('completed is terminal: provider and customer changes both return 409', async () => {
  const providerAttempt = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.providerC,
    body: { status: 'cancelled' },
  });
  assert.equal(providerAttempt.status, 409);
  assert.equal(
    providerAttempt.body.error.message,
    "Booking 'BOOKING-0001' is in terminal status 'completed' and can no longer change."
  );

  const customerAttempt = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0001', {
    token: tokens.customerOne,
    body: { status: 'cancelled' },
  });
  assert.equal(customerAttempt.status, 409);
  assert.match(customerAttempt.body.error.message, /terminal status 'completed'/);
});

test('a customer can cancel their own pending booking (200)', async () => {
  const res = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0002', {
    token: tokens.customerOne,
    body: { status: 'cancelled' },
  });
  assert.equal(res.status, 200, res.text);
  assert.equal(res.body.data.status, 'cancelled');
  assert.deepEqual(
    res.body.data.status_history.map((entry) => entry.status),
    ['pending', 'cancelled']
  );
  assert.equal(res.body.data.status_history[1].changed_by, 'USR-0005');
});

test('a customer may book the same listing again after the previous booking was cancelled', async () => {
  const res = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0002', note: 'Re-request after cancelling the first one.' },
  });
  assert.equal(res.status, 201, res.text);
  assert.equal(res.body.data.booking_id, 'BOOKING-0004');
  assert.equal(res.body.data.status, 'pending');
});

test('admin can reject a pending booking and rejected is terminal (200 then 409)', async () => {
  const reject = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0003', {
    token: tokens.admin,
    body: { status: 'rejected' },
  });
  assert.equal(reject.status, 200, reject.text);
  assert.equal(reject.body.data.status, 'rejected');
  assert.equal(reject.body.data.status_history[1].changed_by, 'USR-0001');

  const revive = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0003', {
    token: tokens.admin,
    body: { status: 'confirmed' },
  });
  assert.equal(revive.status, 409);
  assert.match(revive.body.error.message, /terminal status 'rejected'/);
});

test('admin may confirm and then cancel a booking (confirmed -> cancelled is allowed)', async () => {
  const confirm = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0004', {
    token: tokens.admin,
    body: { status: 'confirmed' },
  });
  assert.equal(confirm.status, 200);
  assert.equal(confirm.body.data.status, 'confirmed');

  const cancel = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0004', {
    token: tokens.admin,
    body: { status: 'cancelled' },
  });
  assert.equal(cancel.status, 200);
  assert.equal(cancel.body.data.status, 'cancelled');
  assert.deepEqual(
    cancel.body.data.status_history.map((entry) => entry.status),
    ['pending', 'confirmed', 'cancelled']
  );
});

// ---------------------------------------------------------------------------
// Listing deletion vs. active bookings and snapshots
// ---------------------------------------------------------------------------

test('a listing with an active booking cannot be deleted (409); unrelated providers still get 403', async () => {
  // LISTING-0004 (Provider C, Electronics, 435, open) gets a fresh pending booking.
  const created = await ctx.request('POST', '/api/v1/bookings', {
    token: tokens.customerOne,
    body: { listing_id: 'LISTING-0004', note: 'Booking to protect the listing from deletion.' },
  });
  assert.equal(created.status, 201, created.text);
  assert.equal(created.body.data.booking_id, 'BOOKING-0005');
  assert.equal(created.body.data.price, 435);

  const blocked = await ctx.request('DELETE', '/api/v1/services/LISTING-0004', { token: tokens.providerC });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.body.error.code, 'CONFLICT');
  assert.equal(
    blocked.body.error.message,
    "Cannot delete listing 'LISTING-0004' while it has 1 active booking(s) (pending or confirmed). Cancel or complete them first."
  );

  const stillOpen = await ctx.request('GET', '/api/v1/services/LISTING-0004');
  assert.equal(stillOpen.status, 200);

  // LISTING-0003 belongs to Provider B; Provider A is not allowed to delete it.
  const wrongOwner = await ctx.request('DELETE', '/api/v1/services/LISTING-0003', { token: tokens.providerA });
  assert.equal(wrongOwner.status, 403);
});

test('after the booking is cancelled the listing can be deleted, and the booking snapshot remains readable', async () => {
  const cancel = await ctx.request('PATCH', '/api/v1/bookings/BOOKING-0005', {
    token: tokens.customerOne,
    body: { status: 'cancelled' },
  });
  assert.equal(cancel.status, 200);

  const removed = await ctx.request('DELETE', '/api/v1/services/LISTING-0004', { token: tokens.providerC });
  assert.equal(removed.status, 204);

  const listingGone = await ctx.request('GET', '/api/v1/services/LISTING-0004');
  assert.equal(listingGone.status, 404);

  const booking = await ctx.request('GET', '/api/v1/bookings/BOOKING-0005', { token: tokens.customerOne });
  assert.equal(booking.status, 200);
  assert.equal(booking.body.data.listing_id, 'LISTING-0004');
  assert.equal(booking.body.data.provider, 'Provider C');
  assert.equal(booking.body.data.category, 'Electronics');
  assert.equal(booking.body.data.price, 435);
  assert.equal(booking.body.data.status, 'cancelled');
});

test('a listing whose bookings are all completed or rejected can be deleted; history is preserved', async () => {
  // LISTING-0001 has BOOKING-0001 (completed) and BOOKING-0003 (rejected) - no active bookings.
  const removed = await ctx.request('DELETE', '/api/v1/services/LISTING-0001', { token: tokens.providerC });
  assert.equal(removed.status, 204);

  const listingGone = await ctx.request('GET', '/api/v1/services/LISTING-0001');
  assert.equal(listingGone.status, 404);

  const history = await ctx.request('GET', '/api/v1/bookings?listing_id=LISTING-0001', { token: tokens.admin });
  assert.equal(history.status, 200);
  assert.deepEqual(
    history.body.data.map((booking) => booking.booking_id),
    ['BOOKING-0001', 'BOOKING-0003']
  );
  assert.equal(history.body.data[0].price, 352);
  assert.equal(history.body.data[0].status_history.length, 3);
});

test('bookings cannot be deleted through the API; cancel via PATCH instead (404 for DELETE)', async () => {
  const res = await ctx.request('DELETE', '/api/v1/bookings/BOOKING-0005', { token: tokens.admin });
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
});
