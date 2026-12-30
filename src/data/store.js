'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { seedDatabase } = require('./seed');

const ID_KINDS = {
  listing: { prefix: 'LISTING', pad: 4 },
  booking: { prefix: 'BOOKING', pad: 4 },
  user: { prefix: 'USR', pad: 4 },
};

/**
 * Tiny JSON-file datastore.
 *
 * Deliberately simple: Task 02 is about Express routing, validation and access control, so the
 * "database" is a local JSON document loaded once into memory and written synchronously after every
 * mutation. It is suitable for single-process local practice only (see README limitations).
 */
class Store {
  constructor({ file, csvFile }) {
    if (!file) throw new Error('Store requires a file path.');
    this.file = file;
    this.csvFile = csvFile;
    this.data = null;
  }

  /**
   * Loads an existing datastore or seeds a brand-new one from the practice CSV when the file is missing.
   */
  init({ autoSeed = true } = {}) {
    if (fs.existsSync(this.file)) return this.load();
    if (!autoSeed) {
      throw new Error(`Data file not found: ${this.file}. Run "npm run seed" first.`);
    }
    if (!this.csvFile) throw new Error('Store requires csvFile to auto-seed a missing data file.');
    this.data = seedDatabase({ dbFile: this.file, csvPath: this.csvFile });
    return this.data;
  }

  load() {
    let parsed;
    try {
      parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (error) {
      throw new Error(`Could not read data file ${this.file}: ${error.message}. Run "npm run seed" to rebuild it.`);
    }
    const shapeOk =
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray(parsed.users) &&
      Array.isArray(parsed.services) &&
      Array.isArray(parsed.bookings) &&
      parsed.counters &&
      typeof parsed.counters === 'object';
    if (!shapeOk) {
      throw new Error(`Data file ${this.file} has an unexpected shape. Run "npm run seed" to rebuild it.`);
    }
    this.data = parsed;
    return parsed;
  }

  /** Atomically persists the in-memory data (write to a temp file, then rename over the target). */
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tempFile = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(tempFile, `${JSON.stringify(this.data, null, 2)}\n`, 'utf8');
    fs.renameSync(tempFile, this.file);
  }

  /** Reserves and returns the next sequential identifier, e.g. LISTING-0025. */
  nextId(kind) {
    const def = ID_KINDS[kind];
    if (!def) throw new Error(`Unknown identifier kind: ${kind}`);
    const next = (this.data.counters[kind] || 0) + 1;
    this.data.counters[kind] = next;
    return `${def.prefix}-${String(next).padStart(def.pad, '0')}`;
  }

  /** Keeps the numeric counter ahead of client-supplied identifiers so later auto IDs never collide. */
  observeNumber(kind, id) {
    const def = ID_KINDS[kind];
    if (!def) throw new Error(`Unknown identifier kind: ${kind}`);
    const match = new RegExp(`^${def.prefix}-(\\d+)$`).exec(String(id));
    if (match) {
      this.data.counters[kind] = Math.max(this.data.counters[kind] || 0, Number(match[1]));
    }
  }
}

function createStore(options) {
  return new Store(options);
}

module.exports = { createStore, Store, ID_KINDS };
