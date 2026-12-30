'use strict';

/**
 * Small dependency-free schema validator.
 *
 * Design goals:
 *  - Field-level, human-readable error messages in a stable shape: { field, message }.
 *  - Strict about types: no silent coercion in JSON bodies ("350" is not accepted for a number).
 *  - Never silently replaces missing or null values; callers must send valid values explicitly.
 *  - Unknown fields are rejected so typos and mass-assignment attempts (e.g. role, owner) fail loudly.
 *  - Trims strings where documented (trim: true is the default for text fields).
 */

function typeName(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function validateString(field, input, rule) {
  if (typeof input !== 'string') {
    return { error: `${field} must be a string (received ${typeName(input)}).` };
  }
  let value = rule.trim === false ? input : input.trim();
  if (rule.lowercase) value = value.toLowerCase();

  if (value.length === 0) return { error: `${field} must not be empty.` };
  if (rule.min !== undefined && value.length < rule.min) {
    return { error: `${field} must be at least ${rule.min} characters (received ${value.length}).` };
  }
  if (rule.max !== undefined && value.length > rule.max) {
    return { error: `${field} must be at most ${rule.max} characters (received ${value.length}).` };
  }
  if (rule.pattern && !rule.pattern.test(value)) {
    return { error: rule.patternMessage || `${field} has an invalid format.` };
  }
  return { value };
}

function validateNumber(field, input, rule, coerce) {
  let candidate = input;
  if (coerce && typeof input === 'string') {
    const trimmed = input.trim();
    if (!/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return { error: `${field} must be a number (received "${input}").` };
    }
    candidate = Number(trimmed);
  }
  if (typeof candidate !== 'number' || !Number.isFinite(candidate)) {
    return { error: `${field} must be a number (received ${typeName(input)}).` };
  }
  if (rule.integer && !Number.isInteger(candidate)) {
    return { error: `${field} must be an integer (received ${candidate}).` };
  }
  const belowMin = rule.min !== undefined && candidate < rule.min;
  const aboveMax = rule.max !== undefined && candidate > rule.max;
  if (belowMin || aboveMax) {
    if (rule.min !== undefined && rule.max !== undefined) {
      return { error: `${field} must be between ${rule.min} and ${rule.max} (received ${candidate}).` };
    }
    if (rule.min !== undefined) {
      return { error: `${field} must be at least ${rule.min} (received ${candidate}).` };
    }
    return { error: `${field} must be at most ${rule.max} (received ${candidate}).` };
  }
  if (rule.maxDecimals !== undefined) {
    const factor = 10 ** rule.maxDecimals;
    if (Math.abs(candidate * factor - Math.round(candidate * factor)) > 1e-9) {
      return {
        error: `${field} must have at most ${rule.maxDecimals} decimal places (received ${candidate}).`,
      };
    }
  }
  return { value: candidate };
}

function validateEnum(field, input, rule) {
  if (typeof input !== 'string' || !rule.values.includes(input)) {
    return { error: rule.enumMessage || `${field} must be one of: ${rule.values.join(', ')}.` };
  }
  return { value: input };
}

/**
 * @param {object} raw - req.body or req.query
 * @param {object} schema - { fieldName: rule }
 * @param {{ partial?: boolean, coerce?: boolean, subject?: string }} [options]
 * @returns {{ errors: Array<{field: string, message: string}>, value: object }}
 */
function validateInput(raw, schema, options = {}) {
  const { partial = false, coerce = false, subject = 'Request body' } = options;
  const allowedFields = Object.keys(schema);

  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    return { errors: [{ field: '_body', message: `${subject} must be a JSON object.` }], value: {} };
  }

  const errors = [];
  for (const key of Object.keys(raw)) {
    if (!Object.prototype.hasOwnProperty.call(schema, key)) {
      errors.push({
        field: key,
        message: `Unknown field '${key}'. Allowed fields: ${allowedFields.length ? allowedFields.join(', ') : '(none)'}.`,
      });
    }
  }

  const value = {};
  let provided = 0;

  for (const field of allowedFields) {
    const rule = schema[field];
    const present = Object.prototype.hasOwnProperty.call(raw, field) && raw[field] !== undefined;
    if (!present) {
      if (rule.required && !partial) errors.push({ field, message: `${field} is required.` });
      continue;
    }
    provided += 1;
    const input = raw[field];
    let result;
    if (rule.type === 'number') result = validateNumber(field, input, rule, coerce);
    else if (rule.type === 'enum') result = validateEnum(field, input, rule);
    else result = validateString(field, input, rule);

    if (result.error) errors.push({ field, message: result.error });
    else value[field] = result.value;
  }

  if (partial && provided === 0 && errors.length === 0) {
    errors.push({
      field: '_body',
      message: `At least one updatable field is required: ${allowedFields.join(', ')}.`,
    });
  }

  return { errors, value };
}

module.exports = { validateInput };
