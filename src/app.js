'use strict';

const express = require('express');
const cors = require('cors');
const { createRequestContext } = require('./middleware/requestContext');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');
const { createApiRouter } = require('./routes');

const API_RESOURCES = [
  { method: 'GET', path: '/health', access: 'public', description: 'Liveness check' },
  { method: 'POST', path: '/api/v1/auth/register', access: 'public', description: 'Register a customer or provider' },
  { method: 'POST', path: '/api/v1/auth/login', access: 'public', description: 'Log in and receive a bearer token' },
  { method: 'GET', path: '/api/v1/auth/me', access: 'authenticated', description: 'Current user profile' },
  { method: 'GET', path: '/api/v1/services', access: 'public', description: 'List/filter service listings' },
  { method: 'GET', path: '/api/v1/services/:id', access: 'public', description: 'Get one service listing' },
  { method: 'POST', path: '/api/v1/services', access: 'provider (own), admin', description: 'Create a service listing' },
  {
    method: 'PATCH',
    path: '/api/v1/services/:id',
    access: 'owning provider, admin',
    description: 'Update a service listing',
  },
  {
    method: 'DELETE',
    path: '/api/v1/services/:id',
    access: 'owning provider, admin',
    description: 'Delete a service listing without active bookings',
  },
  { method: 'GET', path: '/api/v1/bookings', access: 'authenticated (scoped by role)', description: 'List bookings' },
  { method: 'POST', path: '/api/v1/bookings', access: 'customer', description: 'Request a booking for an open listing' },
  { method: 'GET', path: '/api/v1/bookings/:id', access: 'booking customer, its provider, admin', description: 'Get one booking' },
  {
    method: 'PATCH',
    path: '/api/v1/bookings/:id',
    access: 'booking customer (cancel), its provider, admin',
    description: 'Change booking status',
  },
  { method: 'GET', path: '/api/v1/users', access: 'admin', description: 'List users' },
  { method: 'GET', path: '/api/v1/users/:id', access: 'self, admin', description: 'Get one user' },
  { method: 'PATCH', path: '/api/v1/users/:id', access: 'self (name/password), admin (all)', description: 'Update a user' },
  { method: 'DELETE', path: '/api/v1/users/:id', access: 'admin', description: 'Delete an unreferenced user' },
];

/**
 * Builds the Express application. Dependencies are injected so tests and scripts can run
 * isolated instances against temporary datastores without touching the local data/db.json.
 */
function createApp({ config, store, logger = console }) {
  const app = express();
  app.disable('x-powered-by');

  app.use(createRequestContext({ logRequests: config.logRequests, logger }));
  app.use(
    cors({
      origin: config.corsOrigin,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-Request-Id'],
      exposedHeaders: ['Location', 'X-Request-Id', 'WWW-Authenticate'],
      maxAge: 600,
    })
  );
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('X-Frame-Options', 'DENY');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('Cache-Control', 'no-store');
    next();
  });
  // 100kb is plenty for this API's JSON payloads and limits abuse.
  app.use(express.json({ limit: '100kb', strict: true }));

  app.get('/', (req, res) => {
    res.status(200).json({
      data: {
        name: 'SWYNEX Service Marketplace API (practice)',
        version: '1.0.0',
        task: 'SWYNEX MERN Stack Development Internship - Task 02: Build Express API',
        practice_notice:
          'Fictional practice project. All data is synthetic; local/sandbox use only, not a real client or production system.',
        base_path: '/api/v1',
        health: '/health',
        documentation: 'README.md (endpoints, validation rules, access control matrix, evidence)',
        resources: API_RESOURCES,
      },
    });
  });

  app.get('/health', (req, res) => {
    res.status(200).json({
      data: {
        status: 'ok',
        timestamp: new Date().toISOString(),
        uptime_seconds: Math.round(process.uptime()),
      },
    });
  });

  app.use('/api/v1', createApiRouter({ store, config }));

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

module.exports = { createApp, API_RESOURCES };
