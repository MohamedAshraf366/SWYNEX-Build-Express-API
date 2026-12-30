'use strict';

/**
 * Explicit public representations. Listing fields are hand-picked so that sensitive
 * columns (password_hash, password_salt) can never leak into API responses by accident.
 */
function publicUser(user) {
  return {
    user_id: user.user_id,
    name: user.name,
    email: user.email,
    role: user.role,
    provider_name: user.provider_name ?? null,
    created_at: user.created_at,
    updated_at: user.updated_at,
  };
}

function publicService(service) {
  return {
    listing_id: service.listing_id,
    provider: service.provider,
    category: service.category,
    price: service.price,
    status: service.status,
    created_at: service.created_at,
    updated_at: service.updated_at,
  };
}

function publicBooking(booking) {
  return {
    booking_id: booking.booking_id,
    listing_id: booking.listing_id,
    customer_id: booking.customer_id,
    provider: booking.provider,
    category: booking.category,
    price: booking.price,
    note: booking.note,
    status: booking.status,
    status_history: booking.status_history,
    created_at: booking.created_at,
    updated_at: booking.updated_at,
  };
}

module.exports = { publicUser, publicService, publicBooking };
