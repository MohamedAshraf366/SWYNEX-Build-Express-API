'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { startTestServer, ACCOUNTS, PRACTICE_PASSWORD } = require('./helpers');

test('bookings and counters survive a full API restart (JSON datastore persistence)', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'swynex-persistence-'));
  let first;
  let second;
  try {
    // --- First server boot: auto-seeds data/db.json from practice-data.csv ---------------
    first = await startTestServer({ dataDir });
    const customerToken = await first.login(ACCOUNTS.customerOne, PRACTICE_PASSWORD);

    const created = await first.request('POST', '/api/v1/bookings', {
      token: customerToken,
      body: { listing_id: 'LISTING-0001', note: 'Persisted across restart.' },
    });
    assert.equal(created.status, 201, created.text);
    assert.equal(created.body.data.booking_id, 'BOOKING-0001');
    await first.close();
    first = null;

    // --- Second server boot on the same data file: state is loaded, not re-seeded --------
    second = await startTestServer({ dataDir });
    const booking = await second.request('GET', '/api/v1/bookings/BOOKING-0001', { token: customerToken });
    assert.equal(booking.status, 200, booking.text);
    assert.equal(booking.body.data.status, 'pending');
    assert.equal(booking.body.data.note, 'Persisted across restart.');
    assert.equal(booking.body.data.customer_id, 'USR-0005');

    // The booking counter was persisted too, so the next booking is BOOKING-0002.
    const next = await second.request('POST', '/api/v1/bookings', {
      token: customerToken,
      body: { listing_id: 'LISTING-0002' },
    });
    assert.equal(next.status, 201, next.text);
    assert.equal(next.body.data.booking_id, 'BOOKING-0002');

    // Listings were not duplicated by the restart.
    const services = await second.request('GET', '/api/v1/services?limit=50');
    assert.equal(services.body.meta.total, 24);
    await second.close();
    second = null;
  } finally {
    if (first) await first.close();
    if (second) await second.close();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }
});
