'use strict';

/**
 * Application error with an HTTP status, a stable machine-readable code and optional details.
 * Thrown from controllers/middleware and converted to a JSON body by errorHandler.
 */
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }

  static validation(details, message = 'Request validation failed.') {
    return new ApiError(400, 'VALIDATION_ERROR', message, details);
  }

  static unauthorized(code = 'AUTH_REQUIRED', message = 'Authentication is required.') {
    return new ApiError(401, code, message);
  }

  static forbidden(message) {
    return new ApiError(403, 'FORBIDDEN', message);
  }

  static notFound(message) {
    return new ApiError(404, 'NOT_FOUND', message);
  }

  static conflict(message) {
    return new ApiError(409, 'CONFLICT', message);
  }
}

module.exports = { ApiError };
