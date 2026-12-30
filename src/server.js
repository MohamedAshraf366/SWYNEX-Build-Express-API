'use strict';

/**
 * Local server entry point:  npm start  (or npm run dev for auto-restart on file changes).
 * Loads .env when present, validates configuration, opens (or auto-seeds) the JSON datastore
 * and starts listening on PORT (default 4000).
 */

let config;
try {
  require('dotenv').config({ quiet: true });
  const { loadConfig } = require('./config');
  config = loadConfig(process.env);
} catch (error) {
  console.error(`[config] ${error.message}`);
  process.exit(1);
}

const { createStore } = require('./data/store');
const { createApp } = require('./app');

for (const warning of config.warnings) {
  console.warn(`[config] WARNING: ${warning}`);
}

let store;
try {
  store = createStore({ file: config.dataFile, csvFile: config.csvFile });
  store.init({ autoSeed: true });
} catch (error) {
  console.error(`[datastore] ${error.message}`);
  process.exit(1);
}

const app = createApp({ config, store });
const server = app.listen(config.port, () => {
  console.log(`SWYNEX Service Marketplace API (fictional practice project) is running`);
  console.log(`  URL     : http://localhost:${config.port}`);
  console.log(`  Health  : http://localhost:${config.port}/health`);
  console.log(`  API base: http://localhost:${config.port}/api/v1`);
  console.log(`  Data    : ${config.dataFile}`);
  console.log(`  Env     : ${config.nodeEnv}`);
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`[server] Port ${config.port} is already in use. Set PORT in .env to a free port and retry.`);
  } else {
    console.error(`[server] ${error.message}`);
  }
  process.exit(1);
});

function shutdown(signal) {
  console.log(`\n[server] ${signal} received - shutting down.`);
  server.close(() => process.exit(0));
}
process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
