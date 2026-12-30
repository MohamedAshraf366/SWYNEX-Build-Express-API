'use strict';

/**
 * Slices an already-filtered array and returns pagination metadata.
 * `page` and `limit` are expected to be validated integers (defaults: page 1, limit 10).
 */
function paginate(items, query = {}, defaultLimit = 10) {
  const page = query.page ?? 1;
  const limit = query.limit ?? defaultLimit;
  const total = items.length;
  const totalPages = Math.ceil(total / limit);
  const start = (page - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    meta: { page, limit, total, total_pages: totalPages },
  };
}

module.exports = { paginate };
