'use strict';

const express = require('express');
const { createAuthenticate, authorize } = require('../middleware/auth');
const { requireJsonBody, validateBody, validateQuery } = require('../middleware/validate');
const { schemas } = require('../validation/schemas');
const { createAuthController } = require('../controllers/authController');
const { createUsersController } = require('../controllers/usersController');
const { createServicesController } = require('../controllers/servicesController');
const { createBookingsController } = require('../controllers/bookingsController');

/**
 * Versioned API router (/api/v1).
 * Middleware order per route: authenticate -> authorize(role) -> requireJsonBody -> validate -> handler.
 * Ownership and state rules that depend on stored records are enforced inside the controllers.
 */
function createApiRouter({ store, config }) {
  const router = express.Router();

  const authenticate = createAuthenticate({ store, config });
  const auth = createAuthController({ store, config });
  const users = createUsersController({ store });
  const services = createServicesController({ store });
  const bookings = createBookingsController({ store });

  // --- Authentication -------------------------------------------------------
  router.post('/auth/register', requireJsonBody, validateBody(schemas.register), auth.register);
  router.post('/auth/login', requireJsonBody, validateBody(schemas.login), auth.login);
  router.get('/auth/me', authenticate, auth.me);

  // --- Services (marketplace listings) --------------------------------------
  router
    .route('/services')
    .get(validateQuery(schemas.listServicesQuery), services.list)
    .post(
      authenticate,
      authorize('provider', 'admin'),
      requireJsonBody,
      validateBody(schemas.createService),
      services.create
    );

  router
    .route('/services/:id')
    .get(services.get)
    .patch(
      authenticate,
      authorize('provider', 'admin'),
      requireJsonBody,
      validateBody(schemas.updateService, { partial: true }),
      services.update
    )
    .delete(authenticate, authorize('provider', 'admin'), services.remove);

  // --- Bookings (service requests) ------------------------------------------
  router
    .route('/bookings')
    .get(authenticate, validateQuery(schemas.listBookingsQuery), bookings.list)
    .post(
      authenticate,
      authorize('customer'),
      requireJsonBody,
      validateBody(schemas.createBooking),
      bookings.create
    );

  router
    .route('/bookings/:id')
    .get(authenticate, bookings.get)
    .patch(authenticate, requireJsonBody, validateBody(schemas.updateBooking), bookings.updateStatus);

  // --- Users ----------------------------------------------------------------
  router.route('/users').get(authenticate, authorize('admin'), validateQuery(schemas.listUsersQuery), users.list);

  router
    .route('/users/:id')
    .get(authenticate, users.get)
    .patch(authenticate, requireJsonBody, validateBody(schemas.updateUser, { partial: true }), users.update)
    .delete(authenticate, authorize('admin'), users.remove);

  return router;
}

module.exports = { createApiRouter };
