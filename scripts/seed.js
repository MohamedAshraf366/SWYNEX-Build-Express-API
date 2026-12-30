'use strict';

/**
 * npm run seed
 * Rebuilds the local JSON datastore (data/db.json by default) from data/input/practice-data.csv
 * and the documented synthetic practice accounts. Safe to re-run: the file is fully recreated.
 */

require('dotenv').config({ quiet: true });

const { loadConfig } = require('../src/config');
const { seedDatabase, PRACTICE_PASSWORD, DEFAULT_SOURCE_LABEL } = require('../src/data/seed');

function countBy(items, selector) {
  const counts = new Map();
  for (const item of items) {
    const key = selector(item);
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, value]) => `${key}=${value}`)
    .join(', ');
}

function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    console.error(`[seed] Configuration error: ${error.message}`);
    process.exit(1);
  }

  let data;
  try {
    data = seedDatabase({ dbFile: config.dataFile, csvPath: config.csvFile, sourceLabel: DEFAULT_SOURCE_LABEL });
  } catch (error) {
    console.error(`[seed] Failed: ${error.message}`);
    process.exit(1);
  }

  const { services, users, meta } = data;
  console.log('SWYNEX Task 02 - seed local practice datastore');
  console.log(`Source : ${DEFAULT_SOURCE_LABEL} (sha256 ${meta.source_sha256}, ${meta.source_records} records)`);
  console.log(`Output : ${config.dataFile}`);
  console.log('         (file recreated from scratch; any previous local bookings/users were replaced)');
  console.log('');
  console.log('Service listings (listing_id, provider, category, price, status copied from practice-data.csv):');
  console.log(`  total   : ${services.length}`);
  console.log(`  status  : ${countBy(services, (service) => service.status)}`);
  console.log(`  category: ${countBy(services, (service) => service.category)}`);
  console.log(`  provider: ${countBy(services, (service) => service.provider)}`);
  console.log(`  price   : min=${Math.min(...services.map((s) => s.price))} max=${Math.max(...services.map((s) => s.price))} (practice credits)`);
  console.log(`  next ID : ${`LISTING-${String(data.counters.listing + 1).padStart(4, '0')}`}`);
  console.log('');
  console.log('Synthetic practice accounts (fictional, local practice only - NOT real credentials):');
  for (const user of users) {
    const providerNote = user.provider_name ? `  -> ${user.provider_name}` : '';
    console.log(`  ${user.user_id}  ${user.role.padEnd(8)}  ${user.email.padEnd(30)}${providerNote}`);
  }
  console.log(`  Shared practice password for all seeded accounts: ${PRACTICE_PASSWORD}`);
  console.log('  (Only scrypt hashes and salts are stored in the datastore. See README "Synthetic practice accounts".)');
  console.log('');
  console.log('Done. Start the API with: npm start');
}

main();
