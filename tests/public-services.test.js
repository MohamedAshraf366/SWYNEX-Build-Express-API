'use strict';

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { startTestServer, CSV_FILE } = require('./helpers');
const { parsePracticeCsv } = require('../src/data/seed');

let ctx;

before(async () => {
  ctx = await startTestServer();
});

after(async () => {
  await ctx.close();
});

test('GET /health returns an ok status payload', async () => {
  const res = await ctx.request('GET', '/health');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.status, 'ok');
  assert.equal(typeof res.body.data.timestamp, 'string');
});

test('GET / returns the API overview and practice notice', async () => {
  const res = await ctx.request('GET', '/');
  assert.equal(res.status, 200);
  assert.match(res.body.data.name, /Service Marketplace API/);
  assert.match(res.body.data.practice_notice, /fictional practice project/i);
  assert.equal(res.body.data.base_path, '/api/v1');
  assert.ok(Array.isArray(res.body.data.resources));
  assert.ok(res.body.data.resources.length >= 15);
});

test('GET /api/v1/services returns the first page of the 24 seeded listings', async () => {
  const res = await ctx.request('GET', '/api/v1/services');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 10);
  assert.deepEqual(res.body.meta, { page: 1, limit: 10, total: 24, total_pages: 3 });
  assert.equal(res.body.data[0].listing_id, 'LISTING-0001');
  assert.equal(res.body.data[9].listing_id, 'LISTING-0010');
});

test('seeded listings are identical to practice-data.csv on all five supplied fields', async () => {
  const supplied = parsePracticeCsv(fs.readFileSync(CSV_FILE, 'utf8'));
  const res = await ctx.request('GET', '/api/v1/services?limit=50');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 24);

  const projected = res.body.data.map(({ listing_id, provider, category, price, status }) => ({
    listing_id,
    provider,
    category,
    price,
    status,
  }));
  assert.deepEqual(projected, supplied);

  // Prices stay numeric (unit: fictional practice credits) and identifiers stay text.
  for (const service of res.body.data) {
    assert.equal(typeof service.listing_id, 'string');
    assert.equal(typeof service.price, 'number');
    assert.ok(!Number.isNaN(Date.parse(service.created_at)));
    assert.ok(!Number.isNaN(Date.parse(service.updated_at)));
  }
});

test('filter ?status=open returns 11 listings', async () => {
  const res = await ctx.request('GET', '/api/v1/services?status=open&limit=50');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.length, 11);
  assert.equal(res.body.meta.total, 11);
  assert.ok(res.body.data.every((service) => service.status === 'open'));
});

test('filter ?status=pending returns 9 and ?status=closed returns 4 listings', async () => {
  const pending = await ctx.request('GET', '/api/v1/services?status=pending&limit=50');
  const closed = await ctx.request('GET', '/api/v1/services?status=closed&limit=50');
  assert.equal(pending.body.meta.total, 9);
  assert.equal(closed.body.meta.total, 4);
});

test('filter ?category=electronics is case-insensitive and returns 13 listings', async () => {
  const res = await ctx.request('GET', '/api/v1/services?category=electronics&limit=50');
  assert.equal(res.status, 200);
  assert.equal(res.body.meta.total, 13);
  assert.ok(res.body.data.every((service) => service.category === 'Electronics'));
});

test('filter ?provider=provider b is case-insensitive and returns 10 listings', async () => {
  const res = await ctx.request('GET', '/api/v1/services?provider=provider%20b&limit=50');
  assert.equal(res.status, 200);
  assert.equal(res.body.meta.total, 10);
  assert.ok(res.body.data.every((service) => service.provider === 'Provider B'));
});

test('combined filters ?category=home&status=open return LISTING-0008, LISTING-0021 and LISTING-0022', async () => {
  const res = await ctx.request('GET', '/api/v1/services?category=home&status=open');
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.data.map((service) => service.listing_id),
    ['LISTING-0008', 'LISTING-0021', 'LISTING-0022']
  );
  assert.equal(res.body.meta.total, 3);
});

test('pagination ?page=2&limit=5 returns items 6-10 with correct metadata', async () => {
  const res = await ctx.request('GET', '/api/v1/services?page=2&limit=5');
  assert.equal(res.status, 200);
  assert.deepEqual(
    res.body.data.map((service) => service.listing_id),
    ['LISTING-0006', 'LISTING-0007', 'LISTING-0008', 'LISTING-0009', 'LISTING-0010']
  );
  assert.deepEqual(res.body.meta, { page: 2, limit: 5, total: 24, total_pages: 5 });
});

test('a page beyond the last page returns an empty list with unchanged metadata', async () => {
  const res = await ctx.request('GET', '/api/v1/services?page=99&limit=5');
  assert.equal(res.status, 200);
  assert.deepEqual(res.body.data, []);
  assert.deepEqual(res.body.meta, { page: 99, limit: 5, total: 24, total_pages: 5 });
});

test('GET /api/v1/services/LISTING-0001 returns the matching listing', async () => {
  const res = await ctx.request('GET', '/api/v1/services/LISTING-0001');
  assert.equal(res.status, 200);
  assert.equal(res.body.data.listing_id, 'LISTING-0001');
  assert.equal(res.body.data.provider, 'Provider C');
  assert.equal(res.body.data.category, 'Electronics');
  assert.equal(res.body.data.price, 352);
  assert.equal(res.body.data.status, 'open');
});

test('GET /api/v1/services/LISTING-9999 returns 404 NOT_FOUND', async () => {
  const res = await ctx.request('GET', '/api/v1/services/LISTING-9999');
  assert.equal(res.status, 404);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.equal(res.body.error.message, "Service listing 'LISTING-9999' was not found.");
});

test('GET /api/v1/services/abc returns 400 VALIDATION_ERROR for the malformed identifier', async () => {
  const res = await ctx.request('GET', '/api/v1/services/abc');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.equal(res.body.error.details[0].field, 'listing_id');
  assert.match(res.body.error.details[0].message, /LISTING-0000/);
});

test('invalid status filter returns 400 VALIDATION_ERROR', async () => {
  const res = await ctx.request('GET', '/api/v1/services?status=archived');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.equal(res.body.error.details[0].field, 'status');
  assert.equal(res.body.error.details[0].message, 'status must be one of: open, pending, closed.');
});

test('out-of-range or non-numeric pagination values return 400', async () => {
  const tooLarge = await ctx.request('GET', '/api/v1/services?limit=500');
  assert.equal(tooLarge.status, 400);
  assert.equal(tooLarge.body.error.details[0].field, 'limit');
  assert.match(tooLarge.body.error.details[0].message, /between 1 and 50/);

  const zeroPage = await ctx.request('GET', '/api/v1/services?page=0');
  assert.equal(zeroPage.status, 400);
  assert.equal(zeroPage.body.error.details[0].field, 'page');

  const notANumber = await ctx.request('GET', '/api/v1/services?limit=abc');
  assert.equal(notANumber.status, 400);
  assert.match(notANumber.body.error.details[0].message, /limit must be a number/);
});

test('repeated query parameters are rejected with 400', async () => {
  const res = await ctx.request('GET', '/api/v1/services?limit=5&limit=10');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.details[0].field, 'limit');
  assert.match(res.body.error.details[0].message, /received array/);
});

test('unknown query parameters are rejected with 400', async () => {
  const res = await ctx.request('GET', '/api/v1/services?sort=price');
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.equal(res.body.error.message, 'Unknown query parameter(s) supplied.');
  assert.match(res.body.error.details[0].message, /Unknown field 'sort'/);
});

test('unknown routes and unsupported methods return a JSON 404', async () => {
  const unknownRoute = await ctx.request('GET', '/api/v1/unknown');
  assert.equal(unknownRoute.status, 404);
  assert.equal(unknownRoute.body.error.code, 'NOT_FOUND');
  assert.match(unknownRoute.body.error.message, /Route GET \/api\/v1\/unknown was not found/);

  const wrongMethod = await ctx.request('PUT', '/api/v1/services', { body: {} });
  assert.equal(wrongMethod.status, 404);
  assert.equal(wrongMethod.body.error.code, 'NOT_FOUND');
});

test('responses carry X-Request-Id and echo a safe incoming value', async () => {
  const generated = await ctx.request('GET', '/health');
  assert.match(generated.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);

  const echoed = await ctx.request('GET', '/health', { headers: { 'X-Request-Id': 'review-run-001' } });
  assert.equal(echoed.headers.get('x-request-id'), 'review-run-001');

  const unsafe = await ctx.request('GET', '/health', { headers: { 'X-Request-Id': 'bad id with spaces!' } });
  assert.notEqual(unsafe.headers.get('x-request-id'), 'bad id with spaces!');
  assert.match(unsafe.headers.get('x-request-id'), /^[0-9a-f-]{36}$/);
});

test('404 error bodies include a request_id that matches the X-Request-Id header', async () => {
  const res = await ctx.request('GET', '/api/v1/services/LISTING-0404');
  assert.equal(res.status, 404);
  assert.equal(res.body.request_id, res.headers.get('x-request-id'));
});

test('CORS, preflight and baseline security headers are present', async () => {
  const res = await ctx.request('GET', '/health', { headers: { Origin: 'http://localhost:5173' } });
  assert.equal(res.headers.get('access-control-allow-origin'), '*');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-powered-by'), null);

  const preflight = await ctx.request('OPTIONS', '/api/v1/services', {
    headers: {
      Origin: 'http://localhost:5173',
      'Access-Control-Request-Method': 'POST',
      'Access-Control-Request-Headers': 'content-type,authorization',
    },
  });
  assert.equal(preflight.status, 204);
  assert.match(preflight.headers.get('access-control-allow-methods'), /PATCH/);
});
