'use strict';

const { ApiError } = require('../lib/errors');
const { publicBooking } = require('../lib/serializers');
const { paginate } = require('../lib/pagination');
const { assertPathId } = require('../validation/identifiers');
const { ACTIVE_BOOKING_STATUSES } = require('../validation/schemas');
const { findService, findBooking } = require('../lib/domain');

/** Allowed status transitions. Rejected, cancelled and completed are terminal. */
const TRANSITIONS = Object.freeze({
  pending: ['confirmed', 'rejected', 'cancelled'],
  confirmed: ['completed', 'cancelled'],
  rejected: [],
  cancelled: [],
  completed: [],
});

/** Statuses each role may actively set (pending is only ever the initial status). */
const ROLE_TARGETS = Object.freeze({
  customer: ['cancelled'],
  provider: ['confirmed', 'rejected', 'completed', 'cancelled'],
  admin: ['confirmed', 'rejected', 'completed', 'cancelled'],
});

function createBookingsController({ store }) {
  function requireBooking(id) {
    assertPathId(id, 'booking');
    const booking = findBooking(store, id);
    if (!booking) throw ApiError.notFound(`Booking '${id}' was not found.`);
    return booking;
  }

  function canViewBooking(user, booking) {
    if (user.role === 'admin') return true;
    if (user.role === 'customer') return booking.customer_id === user.user_id;
    if (user.role === 'provider') return booking.provider === user.provider_name;
    return false;
  }

  return {
    /**
     * POST /api/v1/bookings - customers only.
     * The booking snapshots provider/category/price from the listing at request time so the
     * record stays meaningful even if the listing is later edited or deleted.
     */
    create(req, res) {
      const input = req.validated.body;
      const service = findService(store, input.listing_id);
      if (!service) throw ApiError.notFound(`Service listing '${input.listing_id}' was not found.`);

      if (service.status !== 'open') {
        throw ApiError.conflict(
          `Service listing '${service.listing_id}' is not open for bookings (current status: ${service.status}).`
        );
      }

      const existingActive = store.data.bookings.find(
        (booking) =>
          booking.listing_id === service.listing_id &&
          booking.customer_id === req.user.user_id &&
          ACTIVE_BOOKING_STATUSES.includes(booking.status)
      );
      if (existingActive) {
        throw ApiError.conflict(
          `You already have an active booking (${existingActive.booking_id}) for listing '${service.listing_id}'.`
        );
      }

      const bookingId = store.nextId('booking');
      const now = new Date().toISOString();
      const booking = {
        booking_id: bookingId,
        listing_id: service.listing_id,
        customer_id: req.user.user_id,
        provider: service.provider,
        category: service.category,
        price: service.price,
        note: input.note ?? null,
        status: 'pending',
        status_history: [{ status: 'pending', changed_by: req.user.user_id, changed_at: now }],
        created_at: now,
        updated_at: now,
      };
      store.data.bookings.push(booking);
      store.save();

      res.status(201).location(`/api/v1/bookings/${bookingId}`).json({ data: publicBooking(booking) });
    },

    /**
     * GET /api/v1/bookings - scoped by role:
     * customer -> own bookings, provider -> bookings addressed to their provider account, admin -> all.
     */
    list(req, res) {
      const { status, listing_id: listingId, page, limit } = req.validated.query;
      let items = [...store.data.bookings].sort((a, b) => a.booking_id.localeCompare(b.booking_id));

      if (req.user.role === 'customer') items = items.filter((booking) => booking.customer_id === req.user.user_id);
      else if (req.user.role === 'provider') items = items.filter((booking) => booking.provider === req.user.provider_name);

      if (status) items = items.filter((booking) => booking.status === status);
      if (listingId) items = items.filter((booking) => booking.listing_id === listingId);

      const { items: pageItems, meta } = paginate(items, { page, limit }, 10);
      res.status(200).json({ data: pageItems.map(publicBooking), meta });
    },

    /** GET /api/v1/bookings/:id - the booking's customer, its provider, or an admin. */
    get(req, res) {
      const booking = requireBooking(req.params.id);
      if (!canViewBooking(req.user, booking)) {
        throw ApiError.forbidden('You do not have access to this booking.');
      }
      res.status(200).json({ data: publicBooking(booking) });
    },

    /**
     * PATCH /api/v1/bookings/:id  body: { "status": "..." }
     * Combines role permissions with the transition table, e.g.:
     *   customer: pending|confirmed -> cancelled (own bookings only)
     *   provider (of the booking) / admin: pending -> confirmed|rejected|cancelled,
     *                                      confirmed -> completed|cancelled
     */
    updateStatus(req, res) {
      const booking = requireBooking(req.params.id);
      const actor = req.user;

      // 1) Ownership / scope check first so strangers learn nothing about the booking state machine.
      if (actor.role === 'customer' && booking.customer_id !== actor.user_id) {
        throw ApiError.forbidden('You can only change the status of your own bookings.');
      }
      if (actor.role === 'provider' && booking.provider !== actor.provider_name) {
        throw ApiError.forbidden('You can only manage bookings addressed to your own provider account.');
      }

      const target = req.validated.body.status;

      // 2) Role permission check.
      const allowedTargets = ROLE_TARGETS[actor.role] || [];
      if (!allowedTargets.includes(target)) {
        if (actor.role === 'customer') {
          throw ApiError.forbidden(`Customers may only cancel their own bookings (requested status '${target}').`);
        }
        throw ApiError.forbidden(`Role '${actor.role}' cannot set a booking status to '${target}'.`);
      }

      // 3) Transition check.
      const allowedNext = TRANSITIONS[booking.status] || [];
      if (!allowedNext.includes(target)) {
        if (allowedNext.length === 0) {
          throw ApiError.conflict(
            `Booking '${booking.booking_id}' is in terminal status '${booking.status}' and can no longer change.`
          );
        }
        throw ApiError.conflict(
          `Invalid status transition from '${booking.status}' to '${target}'. Allowed next statuses: ${allowedNext.join(', ')}.`
        );
      }

      const now = new Date().toISOString();
      booking.status = target;
      booking.updated_at = now;
      booking.status_history.push({ status: target, changed_by: actor.user_id, changed_at: now });
      store.save();

      res.status(200).json({ data: publicBooking(booking) });
    },
  };
}

module.exports = { createBookingsController, TRANSITIONS, ROLE_TARGETS };
