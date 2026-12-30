'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { hashPassword } = require('../lib/security');

/**
 * Synthetic practice accounts. These are fictional (.test email domain, practice-only password)
 * and exist so a reviewer can exercise every role locally. They are NOT real credentials.
 */
const PRACTICE_PASSWORD = 'PracticePass!123';

const SEED_USERS = [
  { user_id: 'USR-0001', name: 'Practice Admin', email: 'admin@example.test', role: 'admin', provider_name: null },
  {
    user_id: 'USR-0002',
    name: 'Practice Provider A',
    email: 'provider.a@example.test',
    role: 'provider',
    provider_name: 'Provider A',
  },
  {
    user_id: 'USR-0003',
    name: 'Practice Provider B',
    email: 'provider.b@example.test',
    role: 'provider',
    provider_name: 'Provider B',
  },
  {
    user_id: 'USR-0004',
    name: 'Practice Provider C',
    email: 'provider.c@example.test',
    role: 'provider',
    provider_name: 'Provider C',
  },
  {
    user_id: 'USR-0005',
    name: 'Practice Customer One',
    email: 'customer.one@example.test',
    role: 'customer',
    provider_name: null,
  },
  {
    user_id: 'USR-0006',
    name: 'Practice Customer Two',
    email: 'customer.two@example.test',
    role: 'customer',
    provider_name: null,
  },
];

const EXPECTED_CSV_HEADER = ['listing_id', 'provider', 'category', 'price', 'status'];
const LISTING_ID_PATTERN = /^LISTING-\d{4}$/;
const SERVICE_STATUSES = ['open', 'pending', 'closed'];
const DEFAULT_SOURCE_LABEL = 'data/input/practice-data.csv';

/**
 * Minimal RFC 4180-style CSV parser (handles quoted fields, escaped quotes, CRLF and a UTF-8 BOM).
 */
function parseCsv(text) {
  const clean = String(text).replace(/^\uFEFF/, '');
  const records = [];
  let record = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      record.push(field);
      field = '';
    } else if (ch === '\n') {
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  if (inQuotes) throw new Error('CSV parse error: unterminated quoted field.');
  return records.filter((cols) => !(cols.length === 1 && cols[0].trim() === ''));
}

/**
 * Parses and strictly validates practice-data.csv.
 * Missing or malformed values raise an error instead of being silently replaced or coerced.
 * @returns {Array<{listing_id: string, provider: string, category: string, price: number, status: string}>}
 */
function parsePracticeCsv(csvText) {
  const records = parseCsv(csvText);
  if (records.length === 0) throw new Error('Practice CSV is empty.');

  const header = records[0].map((col) => col.trim());
  const headerMatches =
    header.length === EXPECTED_CSV_HEADER.length && header.every((col, index) => col === EXPECTED_CSV_HEADER[index]);
  if (!headerMatches) {
    throw new Error(
      `Practice CSV header must be exactly: ${EXPECTED_CSV_HEADER.join(',')} (received: ${header.join(',')}).`
    );
  }

  const dataRows = records.slice(1);
  if (dataRows.length === 0) throw new Error('Practice CSV has a header but no data rows.');

  const seenIds = new Set();
  const listings = [];

  dataRows.forEach((cols, index) => {
    const line = index + 2; // header is line 1
    if (cols.length !== EXPECTED_CSV_HEADER.length) {
      throw new Error(`Practice CSV line ${line}: expected 5 columns, received ${cols.length}.`);
    }
    const [listingId, provider, category, priceRaw, status] = cols.map((col) => col.trim());

    if (!LISTING_ID_PATTERN.test(listingId)) {
      throw new Error(`Practice CSV line ${line}: listing_id "${listingId}" must match LISTING-0000.`);
    }
    if (seenIds.has(listingId)) {
      throw new Error(`Practice CSV line ${line}: duplicate listing_id "${listingId}".`);
    }
    if (provider.length < 2) throw new Error(`Practice CSV line ${line}: provider is missing or too short.`);
    if (category.length < 2) throw new Error(`Practice CSV line ${line}: category is missing or too short.`);
    if (priceRaw === '') throw new Error(`Practice CSV line ${line}: price is missing.`);
    const price = Number(priceRaw);
    if (!Number.isFinite(price)) throw new Error(`Practice CSV line ${line}: price "${priceRaw}" is not a number.`);
    if (price < 1 || price > 10000) {
      throw new Error(`Practice CSV line ${line}: price ${price} is outside the allowed range 1-10000.`);
    }
    if (!SERVICE_STATUSES.includes(status)) {
      throw new Error(
        `Practice CSV line ${line}: status "${status}" must be one of: ${SERVICE_STATUSES.join(', ')}.`
      );
    }

    seenIds.add(listingId);
    listings.push({ listing_id: listingId, provider, category, price, status });
  });

  return listings;
}

/**
 * Builds the full initial database: 24 listings from practice-data.csv + 6 synthetic users.
 */
function buildSeedData({ csvPath, sourceLabel = DEFAULT_SOURCE_LABEL }) {
  if (!csvPath) throw new Error('buildSeedData requires csvPath.');
  const csvBytes = fs.readFileSync(csvPath);
  const listings = parsePracticeCsv(csvBytes.toString('utf8'));
  const now = new Date().toISOString();

  const users = SEED_USERS.map((base) => {
    const { password_salt, password_hash } = hashPassword(PRACTICE_PASSWORD);
    return { ...base, password_salt, password_hash, created_at: now, updated_at: now };
  });

  const services = listings.map((listing) => ({ ...listing, created_at: now, updated_at: now }));

  const highestListingNumber = listings.reduce(
    (max, listing) => Math.max(max, Number(listing.listing_id.slice('LISTING-'.length))),
    0
  );

  return {
    meta: {
      schema_version: 1,
      dataset: 'SWYNEX Task 02 service marketplace - fictional practice data (synthetic, not a real client)',
      seeded_at: now,
      source_file: sourceLabel,
      source_sha256: crypto.createHash('sha256').update(csvBytes).digest('hex'),
      source_records: listings.length,
      notes:
        'The five listing fields are copied from practice-data.csv without changes. Users are synthetic practice accounts.',
    },
    counters: {
      listing: highestListingNumber,
      booking: 0,
      user: users.length,
    },
    users,
    services,
    bookings: [],
  };
}

/**
 * (Re)creates the JSON datastore file from the supplied practice CSV.
 */
function seedDatabase({ dbFile, csvPath, sourceLabel = DEFAULT_SOURCE_LABEL }) {
  if (!dbFile) throw new Error('seedDatabase requires dbFile.');
  const data = buildSeedData({ csvPath, sourceLabel });
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  const tempFile = `${dbFile}.${process.pid}.tmp`;
  fs.writeFileSync(tempFile, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  fs.renameSync(tempFile, dbFile);
  return data;
}

module.exports = {
  PRACTICE_PASSWORD,
  SEED_USERS,
  DEFAULT_SOURCE_LABEL,
  parseCsv,
  parsePracticeCsv,
  buildSeedData,
  seedDatabase,
};
