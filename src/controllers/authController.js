'use strict';

const { ApiError } = require('../lib/errors');
const { hashPassword, verifyPassword, burnPasswordCheck, signAccessToken } = require('../lib/security');
const { publicUser } = require('../lib/serializers');
const { findProviderAccount } = require('../lib/domain');

const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password.';

function createAuthController({ store, config }) {
  function tokenPayload(user) {
    return {
      user: publicUser(user),
      token: signAccessToken(user, config),
      token_type: 'Bearer',
      expires_in: config.jwtExpiresIn,
    };
  }

  return {
    /**
     * POST /api/v1/auth/register
     * Public self-registration. Only the `customer` and `provider` roles can be created here;
     * admin accounts are provisioned by the seed script only.
     */
    register(req, res) {
      const input = req.validated.body;
      const errors = [];

      if (input.role === 'customer' && input.provider_name !== undefined) {
        errors.push({ field: 'provider_name', message: 'provider_name is only allowed when role is provider.' });
      }
      if (input.role === 'provider' && input.provider_name === undefined) {
        errors.push({ field: 'provider_name', message: 'provider_name is required when role is provider.' });
      }
      if (errors.length > 0) throw ApiError.validation(errors);

      const email = input.email; // already trimmed and lower-cased by the validator
      const emailTaken = store.data.users.some((user) => user.email.toLowerCase() === email);
      if (emailTaken) throw ApiError.conflict('An account with this email already exists.');

      let providerName = null;
      if (input.role === 'provider') {
        const clash = findProviderAccount(store, input.provider_name);
        if (clash) throw ApiError.conflict(`A provider named '${clash.provider_name}' is already registered.`);
        providerName = input.provider_name;
      }

      const now = new Date().toISOString();
      const { password_salt, password_hash } = hashPassword(input.password);
      const user = {
        user_id: store.nextId('user'),
        name: input.name,
        email,
        role: input.role,
        provider_name: providerName,
        password_salt,
        password_hash,
        created_at: now,
        updated_at: now,
      };
      store.data.users.push(user);
      store.save();

      res.status(201).json({ data: tokenPayload(user) });
    },

    /**
     * POST /api/v1/auth/login
     * Returns the same generic 401 for unknown emails and wrong passwords.
     */
    login(req, res) {
      const { email, password } = req.validated.body;
      const user = store.data.users.find((candidate) => candidate.email.toLowerCase() === email);

      if (!user) {
        burnPasswordCheck(password);
        throw new ApiError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
      }
      if (!verifyPassword(password, user.password_salt, user.password_hash)) {
        throw new ApiError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
      }

      res.status(200).json({ data: tokenPayload(user) });
    },

    /** GET /api/v1/auth/me - returns the profile of the authenticated caller. */
    me(req, res) {
      res.status(200).json({ data: publicUser(req.user) });
    },
  };
}

module.exports = { createAuthController, INVALID_CREDENTIALS_MESSAGE };
