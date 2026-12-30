'use strict';

const { ApiError } = require('../lib/errors');
const { publicService } = require('../lib/serializers');
const { paginate } = require('../lib/pagination');
const { assertPathId } = require('../validation/identifiers');
const { ACTIVE_BOOKING_STATUSES } = require('../validation/schemas');
const { findService, findProviderAccount, providerReferenceError, bookingsForListing } = require('../lib/domain');

function createServicesController({ store }) {
  function requireService(id) {
    assertPathId(id, 'listing');
    const service = findService(store, id);
    if (!service) throw ApiError.notFound(`Service listing '${id}' was not found.`);
    return service;
  }

  function canModify(actor, service) {
    if (actor.role === 'admin') return true;
    return actor.role === 'provider' && actor.provider_name === service.provider;
  }

  return {
    /**
     * GET /api/v1/services (public)
     * Optional filters: category, status, provider (category/provider are exact, case-insensitive).
     */
    list(req, res) {
      const { category, status, provider, page, limit } = req.validated.query;
      let items = [...store.data.services].sort((a, b) => a.listing_id.localeCompare(b.listing_id));

      if (category) items = items.filter((service) => service.category.toLowerCase() === category.toLowerCase());
      if (status) items = items.filter((service) => service.status === status);
      if (provider) items = items.filter((service) => service.provider.toLowerCase() === provider.toLowerCase());

      const { items: pageItems, meta } = paginate(items, { page, limit }, 10);
      res.status(200).json({ data: pageItems.map(publicService), meta });
    },

    /** GET /api/v1/services/:id (public) */
    get(req, res) {
      const service = requireService(req.params.id);
      res.status(200).json({ data: publicService(service) });
    },

    /**
     * POST /api/v1/services - provider (own listings only) or admin.
     * listing_id is optional; when omitted the server assigns the next LISTING-NNNN identifier.
     */
    create(req, res) {
      const input = req.validated.body;
      const errors = [];

      const providerAccount = findProviderAccount(store, input.provider);
      if (!providerAccount) errors.push(providerReferenceError(store, 'provider'));
      if (errors.length > 0) throw ApiError.validation(errors);

      const canonicalProvider = providerAccount.provider_name;
      if (req.user.role === 'provider' && req.user.provider_name !== canonicalProvider) {
        throw ApiError.forbidden(
          `Providers can only create listings for their own provider account ('${req.user.provider_name}').`
        );
      }

      if (input.listing_id !== undefined) {
        const existing = findService(store, input.listing_id);
        if (existing) throw ApiError.conflict(`Service listing '${input.listing_id}' already exists.`);
      }

      const listingId = input.listing_id ?? store.nextId('listing');
      const now = new Date().toISOString();
      const service = {
        listing_id: listingId,
        provider: canonicalProvider,
        category: input.category,
        price: input.price,
        status: input.status,
        created_at: now,
        updated_at: now,
      };
      store.data.services.push(service);
      if (input.listing_id !== undefined) store.observeNumber('listing', listingId);
      store.save();

      res.status(201).location(`/api/v1/services/${listingId}`).json({ data: publicService(service) });
    },

    /**
     * PATCH /api/v1/services/:id - the owning provider or an admin.
     * Only the owning provider or an admin can reach the update; non-owner providers and customers
     * are rejected with 403. Admin may reassign `provider`; providers cannot.
     */
    update(req, res) {
      const service = requireService(req.params.id);
      if (!canModify(req.user, service)) {
        throw ApiError.forbidden('Only the provider that owns this listing or an admin can modify it.');
      }

      const input = req.validated.body;
      let nextProvider;

      if (input.provider !== undefined) {
        const providerAccount = findProviderAccount(store, input.provider);
        if (!providerAccount) throw ApiError.validation([providerReferenceError(store, 'provider')]);
        if (req.user.role !== 'admin' && providerAccount.provider_name !== req.user.provider_name) {
          throw ApiError.forbidden('Providers cannot reassign a listing to another provider.');
        }
        nextProvider = providerAccount.provider_name;
      }

      if (nextProvider !== undefined) service.provider = nextProvider;
      if (input.category !== undefined) service.category = input.category;
      if (input.price !== undefined) service.price = input.price;
      if (input.status !== undefined) service.status = input.status;
      service.updated_at = new Date().toISOString();
      store.save();

      res.status(200).json({ data: publicService(service) });
    },

    /**
     * DELETE /api/v1/services/:id - the owning provider or an admin.
     * Listings with pending/confirmed bookings cannot be deleted (409) to keep booking records valid.
     * Historical (cancelled/rejected/completed) bookings keep their snapshot fields after deletion.
     */
    remove(req, res) {
      const service = requireService(req.params.id);
      if (!canModify(req.user, service)) {
        throw ApiError.forbidden('Only the provider that owns this listing or an admin can delete it.');
      }

      const activeBookings = bookingsForListing(store, service.listing_id).filter((booking) =>
        ACTIVE_BOOKING_STATUSES.includes(booking.status)
      );
      if (activeBookings.length > 0) {
        throw ApiError.conflict(
          `Cannot delete listing '${service.listing_id}' while it has ${activeBookings.length} active booking(s) (pending or confirmed). Cancel or complete them first.`
        );
      }

      store.data.services = store.data.services.filter((candidate) => candidate.listing_id !== service.listing_id);
      store.save();
      res.status(204).end();
    },
  };
}

module.exports = { createServicesController };
