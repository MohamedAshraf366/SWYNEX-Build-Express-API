'use strict';

const { ApiError } = require('../lib/errors');
const { publicUser } = require('../lib/serializers');
const { hashPassword } = require('../lib/security');
const { paginate } = require('../lib/pagination');
const { assertPathId } = require('../validation/identifiers');
const {
  findUser,
  findProviderAccount,
  servicesOwnedByProvider,
  bookingsForProvider,
  bookingsForCustomer,
} = require('../lib/domain');

function createUsersController({ store }) {
  function requireTargetUser(id) {
    assertPathId(id, 'user');
    const target = findUser(store, id);
    if (!target) throw ApiError.notFound(`User '${id}' was not found.`);
    return target;
  }

  function adminCount() {
    return store.data.users.filter((user) => user.role === 'admin').length;
  }

  return {
    /** GET /api/v1/users - admin only, optional ?role= filter, paginated, never returns password data. */
    list(req, res) {
      const { role, page, limit } = req.validated.query;
      let users = [...store.data.users].sort((a, b) => a.user_id.localeCompare(b.user_id));
      if (role) users = users.filter((user) => user.role === role);
      const { items, meta } = paginate(users, { page, limit }, 10);
      res.status(200).json({ data: items.map(publicUser), meta });
    },

    /** GET /api/v1/users/:id - admin or the user themself. */
    get(req, res) {
      const target = requireTargetUser(req.params.id);
      if (req.user.role !== 'admin' && req.user.user_id !== target.user_id) {
        throw ApiError.forbidden('You can only view your own user profile.');
      }
      res.status(200).json({ data: publicUser(target) });
    },

    /**
     * PATCH /api/v1/users/:id
     * - name / password: the user themself or an admin.
     * - role / provider_name: admins only, with integrity rules (see README "Access control").
     */
    update(req, res) {
      const target = requireTargetUser(req.params.id);
      const actor = req.user;
      const isAdmin = actor.role === 'admin';
      const isSelf = actor.user_id === target.user_id;

      if (!isAdmin && !isSelf) throw ApiError.forbidden('You can only update your own user profile.');

      const input = req.validated.body;
      if (!isAdmin && (input.role !== undefined || input.provider_name !== undefined)) {
        throw ApiError.forbidden('Only admins can change role or provider_name.');
      }

      const ownedListings = target.role === 'provider' ? servicesOwnedByProvider(store, target.provider_name) : [];
      const referencedBookings = target.role === 'provider' ? bookingsForProvider(store, target.provider_name) : [];
      const hasProviderReferences = ownedListings.length > 0 || referencedBookings.length > 0;
      const referenceSummary =
        `${ownedListings.length} service listing(s) and ${referencedBookings.length} booking record(s)`;

      let nextRole = target.role;
      let nextProviderName = target.provider_name ?? null;

      // 1) Role change rules (admins only, already enforced above).
      if (input.role !== undefined && input.role !== target.role) {
        if (isSelf) throw ApiError.conflict('Admins cannot change their own role.');
        if (target.role === 'admin' && adminCount() <= 1) {
          throw ApiError.conflict('At least one admin account must remain.');
        }
        if (target.role === 'provider' && hasProviderReferences) {
          throw ApiError.conflict(
            `Cannot change role: provider '${target.provider_name}' still owns or is referenced by ${referenceSummary}.`
          );
        }
        nextRole = input.role;
      }

      // 2) provider_name rules, evaluated against the resulting role.
      if (nextRole !== 'provider') {
        nextProviderName = null;
        if (input.provider_name !== undefined) {
          throw ApiError.validation([
            { field: 'provider_name', message: 'provider_name is only allowed for users with the provider role.' },
          ]);
        }
      } else {
        if (input.provider_name !== undefined) {
          const desired = input.provider_name;
          const clash = findProviderAccount(store, desired);
          if (clash && clash.user_id !== target.user_id) {
            throw ApiError.conflict(`A provider named '${clash.provider_name}' is already registered.`);
          }
          const current = target.provider_name ?? null;
          const isRename = current === null || current.toLowerCase() !== desired.toLowerCase();
          if (isRename && target.role === 'provider' && hasProviderReferences) {
            throw ApiError.conflict(
              `provider_name cannot be changed while provider '${current}' still owns or is referenced by ${referenceSummary}.`
            );
          }
          nextProviderName = clash && clash.user_id === target.user_id ? clash.provider_name : desired;
        }
        if (!nextProviderName) {
          throw ApiError.validation([
            { field: 'provider_name', message: 'provider_name is required when assigning the provider role.' },
          ]);
        }
      }

      // 3) All checks passed - apply the changes atomically in memory, then persist once.
      const now = new Date().toISOString();
      if (input.name !== undefined) target.name = input.name;
      if (input.password !== undefined) {
        const { password_salt, password_hash } = hashPassword(input.password);
        target.password_salt = password_salt;
        target.password_hash = password_hash;
      }
      target.role = nextRole;
      target.provider_name = nextProviderName;
      target.updated_at = now;
      store.save();

      res.status(200).json({ data: publicUser(target) });
    },

    /**
     * DELETE /api/v1/users/:id - admin only.
     * Blocked when the account is the caller, the last admin, or is referenced by listings/bookings
     * (records are kept for audit; nothing is cascade-deleted).
     */
    remove(req, res) {
      const target = requireTargetUser(req.params.id);

      if (target.user_id === req.user.user_id) {
        throw ApiError.conflict('Admins cannot delete their own account.');
      }
      if (target.role === 'admin' && adminCount() <= 1) {
        throw ApiError.conflict('At least one admin account must remain.');
      }

      if (target.role === 'provider') {
        const listings = servicesOwnedByProvider(store, target.provider_name);
        if (listings.length > 0) {
          throw ApiError.conflict(
            `Cannot delete user: provider '${target.provider_name}' still owns ${listings.length} service listing(s).`
          );
        }
        const providerBookings = bookingsForProvider(store, target.provider_name);
        if (providerBookings.length > 0) {
          throw ApiError.conflict(
            `Cannot delete user: ${providerBookings.length} booking record(s) reference provider '${target.provider_name}' and must be kept for audit.`
          );
        }
      }

      const customerBookings = bookingsForCustomer(store, target.user_id);
      if (customerBookings.length > 0) {
        throw ApiError.conflict(
          `Cannot delete user: ${customerBookings.length} booking record(s) reference this customer and must be kept for audit.`
        );
      }

      store.data.users = store.data.users.filter((user) => user.user_id !== target.user_id);
      store.save();
      res.status(204).end();
    },
  };
}

module.exports = { createUsersController };
