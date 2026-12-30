'use strict';

/**
 * Shared lookup helpers. Services are linked to provider accounts by the documented
 * `provider` / `provider_name` string (compared case-insensitively, stored in canonical casing).
 */

function findProviderAccount(store, name) {
  const needle = String(name).trim().toLowerCase();
  return (
    store.data.users.find(
      (user) =>
        user.role === 'provider' &&
        typeof user.provider_name === 'string' &&
        user.provider_name.toLowerCase() === needle
    ) || null
  );
}

function registeredProviderNames(store) {
  return store.data.users
    .filter((user) => user.role === 'provider' && user.provider_name)
    .map((user) => user.provider_name)
    .sort((a, b) => a.localeCompare(b));
}

function providerReferenceError(store, field = 'provider') {
  const names = registeredProviderNames(store);
  return {
    field,
    message: `${field} must reference a registered provider account. Registered providers: ${
      names.length ? names.join(', ') : '(none)'
    }.`,
  };
}

/** Resolves a provider string to the canonical registered provider_name (case-insensitive match). */
function resolveProviderName(store, name) {
  const account = findProviderAccount(store, name);
  return account ? account.provider_name : null;
}

function findService(store, listingId) {
  return store.data.services.find((service) => service.listing_id === listingId) || null;
}

function findUser(store, userId) {
  return store.data.users.find((user) => user.user_id === userId) || null;
}

function findBooking(store, bookingId) {
  return store.data.bookings.find((booking) => booking.booking_id === bookingId) || null;
}

function servicesOwnedByProvider(store, providerName) {
  if (!providerName) return [];
  return store.data.services.filter((service) => service.provider === providerName);
}

function bookingsForProvider(store, providerName) {
  if (!providerName) return [];
  return store.data.bookings.filter((booking) => booking.provider === providerName);
}

function bookingsForCustomer(store, userId) {
  return store.data.bookings.filter((booking) => booking.customer_id === userId);
}

function bookingsForListing(store, listingId) {
  return store.data.bookings.filter((booking) => booking.listing_id === listingId);
}

module.exports = {
  findProviderAccount,
  registeredProviderNames,
  providerReferenceError,
  resolveProviderName,
  findService,
  findUser,
  findBooking,
  servicesOwnedByProvider,
  bookingsForProvider,
  bookingsForCustomer,
  bookingsForListing,
};
