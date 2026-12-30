'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  parseCsv,
  parsePracticeCsv,
  buildSeedData,
  seedDatabase,
  PRACTICE_PASSWORD,
  SEED_USERS,
} = require('../src/data/seed');
const { createStore } = require('../src/data/store');
const { verifyPassword } = require('../src/lib/security');
const { loadConfig, PROJECT_ROOT, DEV_FALLBACK_SECRET, EXAMPLE_PLACEHOLDER } = require('../src/config');
const { CSV_FILE } = require('./helpers');

const HEADER = 'listing_id,provider,category,price,status';
const SUPPLIED_SHA256 = '4918b8d5149a8c3057063be5be3ad4080e14bac600bcd335fafcd53360895a3e';
const DICTIONARY_SHA256 = 'dece38c62f8326f06fbe610b66fe119cd39bba441ad7e13849978f23c8d1bcec';
const MOCK_JSON_SHA256 = '615140a0decf2422a93f4df5bba7b603b0cd15ce15b504bffb0c0a841c370cd1';
const INPUT_DIR = path.join(__dirname, '..', 'data', 'input');

function tempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

// ---------------------------------------------------------------------------
// CSV parsing (input integrity)
// ---------------------------------------------------------------------------

test('parseCsv handles quoted fields, escaped quotes, CRLF line endings and a UTF-8 BOM', () => {
  const rows = parseCsv('\uFEFFa,b,c\r\n"x, y","he said ""hi""",3\r\n\r\n');
  assert.deepEqual(rows, [
    ['a', 'b', 'c'],
    ['x, y', 'he said "hi"', '3'],
  ]);
});

test('parsePracticeCsv returns all 24 supplied records with the documented values', () => {
  const bytes = fs.readFileSync(CSV_FILE);
  assert.equal(crypto.createHash('sha256').update(bytes).digest('hex'), SUPPLIED_SHA256);

  const listings = parsePracticeCsv(bytes.toString('utf8'));
  assert.equal(listings.length, 24);
  assert.deepEqual(listings[0], {
    listing_id: 'LISTING-0001',
    provider: 'Provider C',
    category: 'Electronics',
    price: 352,
    status: 'open',
  });
  assert.deepEqual(listings[23], {
    listing_id: 'LISTING-0024',
    provider: 'Provider B',
    category: 'Electronics',
    price: 253,
    status: 'pending',
  });
  assert.equal(listings.filter((row) => row.status === 'open').length, 11);
  assert.equal(listings.filter((row) => row.status === 'pending').length, 9);
  assert.equal(listings.filter((row) => row.status === 'closed').length, 4);
  assert.ok(listings.every((row) => typeof row.price === 'number' && Number.isFinite(row.price)));
});

test('the supplied input copies are byte-identical to the originals and the companion JSON matches the CSV', () => {
  const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const dictionaryFile = path.join(INPUT_DIR, 'data-dictionary.csv');
  const mockJsonFile = path.join(INPUT_DIR, 'mock-input.json');

  assert.equal(sha256(dictionaryFile), DICTIONARY_SHA256);
  assert.equal(sha256(mockJsonFile), MOCK_JSON_SHA256);

  // data-dictionary.csv documents exactly the five supplied fields, in order.
  const dictionaryRows = parseCsv(fs.readFileSync(dictionaryFile, 'utf8'));
  assert.deepEqual(dictionaryRows[0], ['field', 'example', 'meaning_or_unit']);
  assert.deepEqual(
    dictionaryRows.slice(1).map((row) => row[0]),
    HEADER.split(',')
  );

  // mock-input.json is the JSON rendition of the same 24 listings; the CSV remains the seed source.
  const mockListings = JSON.parse(fs.readFileSync(mockJsonFile, 'utf8'));
  assert.equal(mockListings.length, 24);
  assert.deepEqual(mockListings, parsePracticeCsv(fs.readFileSync(CSV_FILE, 'utf8')));
});

test('parsePracticeCsv fails loudly on malformed input instead of silently fixing values', () => {
  const bad = (label, csv, pattern) => {
    assert.throws(() => parsePracticeCsv(csv), pattern, label);
  };
  bad('empty file', '', /empty/);
  bad('wrong header', 'id,provider,category,price,status\nLISTING-0001,Provider A,Home,10,open', /header must be exactly/);
  bad('reordered header', 'provider,listing_id,category,price,status\nProvider A,LISTING-0001,Home,10,open', /header must be exactly/);
  bad('header only', `${HEADER}\n`, /no data rows/);
  bad('too few columns', `${HEADER}\nLISTING-0001,Provider A,Home,10`, /expected 5 columns/);
  bad('bad listing id', `${HEADER}\nA-1,Provider A,Home,10,open`, /listing_id "A-1" must match LISTING-0000/);
  bad('duplicate listing id', `${HEADER}\nLISTING-0001,Provider A,Home,10,open\nLISTING-0001,Provider B,Home,12,open`, /duplicate listing_id "LISTING-0001"/);
  bad('missing price', `${HEADER}\nLISTING-0001,Provider A,Home,,open`, /price is missing/);
  bad('non-numeric price', `${HEADER}\nLISTING-0001,Provider A,Home,free,open`, /price "free" is not a number/);
  bad('price out of range', `${HEADER}\nLISTING-0001,Provider A,Home,0,open`, /outside the allowed range 1-10000/);
  bad('invalid status', `${HEADER}\nLISTING-0001,Provider A,Home,10,lost`, /status "lost" must be one of: open, pending, closed/);
  bad('missing provider', `${HEADER}\nLISTING-0001,,Home,10,open`, /provider is missing or too short/);
  bad('missing category', `${HEADER}\nLISTING-0001,Provider A,,10,open`, /category is missing or too short/);
});

// ---------------------------------------------------------------------------
// Seed data
// ---------------------------------------------------------------------------

test('buildSeedData copies the 24 listings unchanged and creates six synthetic password-hashed users', () => {
  const data = buildSeedData({ csvPath: CSV_FILE });
  const listings = parsePracticeCsv(fs.readFileSync(CSV_FILE, 'utf8'));

  assert.equal(data.meta.schema_version, 1);
  assert.equal(data.meta.source_records, 24);
  assert.equal(data.meta.source_sha256, SUPPLIED_SHA256);
  assert.match(data.meta.dataset, /fictional practice data/);

  assert.deepEqual(
    data.services.map(({ listing_id, provider, category, price, status }) => ({
      listing_id,
      provider,
      category,
      price,
      status,
    })),
    listings
  );
  for (const service of data.services) {
    assert.deepEqual(Object.keys(service).sort(), [
      'category',
      'created_at',
      'listing_id',
      'price',
      'provider',
      'status',
      'updated_at',
    ]);
  }

  assert.equal(data.users.length, 6);
  assert.deepEqual(
    data.users.map((user) => `${user.user_id}:${user.role}:${user.provider_name}`),
    [
      'USR-0001:admin:null',
      'USR-0002:provider:Provider A',
      'USR-0003:provider:Provider B',
      'USR-0004:provider:Provider C',
      'USR-0005:customer:null',
      'USR-0006:customer:null',
    ]
  );

  const salts = new Set();
  for (const user of data.users) {
    assert.match(user.password_hash, /^[0-9a-f]{128}$/);
    assert.match(user.password_salt, /^[0-9a-f]{32}$/);
    assert.notEqual(user.password_hash, PRACTICE_PASSWORD);
    assert.equal(verifyPassword(PRACTICE_PASSWORD, user.password_salt, user.password_hash), true);
    assert.equal(verifyPassword('WrongPassword123', user.password_salt, user.password_hash), false);
    salts.add(user.password_salt);
    assert.match(user.email, /@example\.test$/);
  }
  assert.equal(salts.size, 6, 'Every seeded user must have a unique salt.');

  assert.deepEqual(data.counters, { listing: 24, booking: 0, user: 6 });
  assert.deepEqual(data.bookings, []);
  assert.equal(SEED_USERS.length, 6);
});

test('buildSeedData requires an existing CSV path', () => {
  assert.throws(() => buildSeedData({}), /requires csvPath/);
  assert.throws(() => buildSeedData({ csvPath: path.join(os.tmpdir(), 'missing-swynex-file.csv') }), /ENOENT/);
});

test('seedDatabase creates missing directories, writes the datastore and is deterministic in content', () => {
  const dir = tempDir('swynex-seed-');
  try {
    const dbFile = path.join(dir, 'nested', 'db.json');
    const first = seedDatabase({ dbFile, csvPath: CSV_FILE });
    assert.ok(fs.existsSync(dbFile));
    const onDisk = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    assert.deepEqual(onDisk, first);
    assert.equal(onDisk.services.length, 24);

    // Re-seeding replaces any previous local state.
    first.bookings.push({ booking_id: 'BOOKING-9999' });
    fs.writeFileSync(dbFile, JSON.stringify(first), 'utf8');
    const second = seedDatabase({ dbFile, csvPath: CSV_FILE });
    assert.deepEqual(second.bookings, []);
    assert.equal(second.services.length, 24);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------

test('createStore auto-seeds a missing file, then generates sequential identifiers', () => {
  const dir = tempDir('swynex-store-');
  try {
    const file = path.join(dir, 'db.json');
    const store = createStore({ file, csvFile: CSV_FILE });
    const data = store.init();
    assert.equal(data.services.length, 24);
    assert.ok(fs.existsSync(file));

    assert.equal(store.nextId('listing'), 'LISTING-0025');
    assert.equal(store.nextId('listing'), 'LISTING-0026');
    assert.equal(store.nextId('booking'), 'BOOKING-0001');
    assert.equal(store.nextId('user'), 'USR-0007');
    store.observeNumber('listing', 'LISTING-0100');
    assert.equal(store.nextId('listing'), 'LISTING-0101');
    assert.throws(() => store.nextId('unknown'), /Unknown identifier kind/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store persists mutations and reloads them in a new instance', () => {
  const dir = tempDir('swynex-store-');
  try {
    const file = path.join(dir, 'db.json');
    const store = createStore({ file, csvFile: CSV_FILE });
    store.init();
    store.data.bookings.push({ booking_id: 'BOOKING-0001', listing_id: 'LISTING-0001', status: 'pending' });
    store.data.counters.booking = 1;
    store.save();

    const reloaded = createStore({ file, csvFile: CSV_FILE });
    const data = reloaded.init({ autoSeed: false });
    assert.equal(data.bookings.length, 1);
    assert.equal(data.bookings[0].booking_id, 'BOOKING-0001');
    assert.equal(data.counters.booking, 1);
    assert.equal(reloaded.nextId('booking'), 'BOOKING-0002');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('store reports missing, corrupt or mis-shaped data files clearly', () => {
  const dir = tempDir('swynex-store-');
  try {
    const missing = createStore({ file: path.join(dir, 'missing.json'), csvFile: CSV_FILE });
    assert.throws(() => missing.init({ autoSeed: false }), /Data file not found/);

    const corruptFile = path.join(dir, 'corrupt.json');
    fs.writeFileSync(corruptFile, '{ this is not json', 'utf8');
    const corrupt = createStore({ file: corruptFile, csvFile: CSV_FILE });
    assert.throws(() => corrupt.init(), /Could not read data file .* Run "npm run seed" to rebuild it/);

    const wrongShapeFile = path.join(dir, 'wrong-shape.json');
    fs.writeFileSync(wrongShapeFile, JSON.stringify({ users: [] }), 'utf8');
    const wrongShape = createStore({ file: wrongShapeFile, csvFile: CSV_FILE });
    assert.throws(() => wrongShape.init(), /unexpected shape/);

    assert.throws(() => createStore({}), /requires a file path/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

test('loadConfig provides safe local defaults and warns about the fallback dev secret', () => {
  const config = loadConfig({});
  assert.equal(config.nodeEnv, 'development');
  assert.equal(config.port, 4000);
  assert.equal(config.jwtSecret, DEV_FALLBACK_SECRET);
  assert.equal(config.jwtSecret.length >= 32, true);
  assert.equal(config.jwtExpiresIn, '1h');
  assert.equal(config.jwtIssuer, 'swynex-practice-api');
  assert.equal(config.jwtAudience, 'swynex-practice-client');
  assert.equal(config.dataFile, path.join(PROJECT_ROOT, 'data', 'db.json'));
  assert.equal(config.csvFile, path.join(PROJECT_ROOT, 'data', 'input', 'practice-data.csv'));
  assert.equal(config.corsOrigin, '*');
  assert.equal(config.logRequests, true);
  assert.equal(config.warnings.length, 1);
  assert.match(config.warnings[0], /LOCAL-PRACTICE-ONLY fallback secret/);
});

test('loadConfig refuses weak or placeholder secrets in production', () => {
  assert.throws(() => loadConfig({ NODE_ENV: 'production' }), /JWT_SECRET must be set to a strong value/);
  assert.throws(
    () => loadConfig({ NODE_ENV: 'production', JWT_SECRET: EXAMPLE_PLACEHOLDER }),
    /JWT_SECRET must be set to a strong value/
  );
  assert.throws(
    () => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'too-short-secret' }),
    /JWT_SECRET must be set to a strong value/
  );

  const strongSecret = 'a'.repeat(48);
  const config = loadConfig({ NODE_ENV: 'production', JWT_SECRET: strongSecret });
  assert.equal(config.jwtSecret, strongSecret);
  assert.equal(config.isProduction, true);
  assert.equal(config.warnings.length, 0);
});

test('loadConfig warns about short non-placeholder secrets and privileged ports outside production', () => {
  const shortSecret = loadConfig({ JWT_SECRET: 'short-local-secret', PORT: '80' });
  assert.equal(shortSecret.jwtSecret, 'short-local-secret');
  assert.equal(shortSecret.port, 80);
  assert.equal(shortSecret.warnings.length, 2);
  assert.match(shortSecret.warnings[0], /PORT 80 is a privileged port/);
  assert.match(shortSecret.warnings[1], /shorter than 32 characters/);
});

test('loadConfig validates PORT and JWT_EXPIRES_IN formats', () => {
  for (const port of ['abc', '0', '70000', '4000.5']) {
    assert.throws(() => loadConfig({ PORT: port }), /PORT must be an integer between 1 and 65535/, port);
  }
  assert.throws(() => loadConfig({ JWT_EXPIRES_IN: '1 hour' }), /JWT_EXPIRES_IN must look like/);
  assert.throws(() => loadConfig({ JWT_EXPIRES_IN: '0h' }), /JWT_EXPIRES_IN must look like/);

  const config = loadConfig({
    NODE_ENV: 'test',
    PORT: '5000',
    JWT_EXPIRES_IN: '30m',
    DATA_FILE: './tmp/custom.json',
    CORS_ORIGIN: 'http://localhost:5173, http://localhost:3000',
    JWT_SECRET: 'b'.repeat(40),
  });
  assert.equal(config.port, 5000);
  assert.equal(config.jwtExpiresIn, '30m');
  assert.equal(config.dataFile, path.join(PROJECT_ROOT, 'tmp', 'custom.json'));
  assert.deepEqual(config.corsOrigin, ['http://localhost:5173', 'http://localhost:3000']);
  assert.equal(config.logRequests, false);
  assert.equal(config.isTest, true);

  const absolute = loadConfig({ DATA_FILE: path.join(os.tmpdir(), 'swynex-absolute.json') });
  assert.equal(absolute.dataFile, path.join(os.tmpdir(), 'swynex-absolute.json'));
});
