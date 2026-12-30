# SWYNEX Task 02 — Service Marketplace REST API (Express)

> **Fictional practice project.** Built for the **SWYNEX MERN Stack Development Internship — Task 02:
> Build Express API**. This is a simulated service-marketplace case, not a real client engagement.
> Every provider, user, email address, password and booking in this repository is synthetic and
> exists only for local practice. No real accounts, production systems or personal data are used.

A local REST API built with **Node.js and Express** that exposes a service marketplace with
**input validation** and **role-based access control**. The 24 service listings come from the
supplied `practice-data.csv` and keep their five fields unchanged. Reviewers can log in as seeded
customer, provider and admin accounts to exercise every route.

| Deliverable | Where to look |
| --- | --- |
| Working Express API | `src/` — start with `npm start` |
| Supplied inputs (unchanged) | `data/input/practice-data.csv`, `data/input/data-dictionary.csv`, `data/input/mock-input.json` |
| Filled validation register (44 cases) | [`docs/validation-results.csv`](docs/validation-results.csv) |
| Readable request/response evidence | [`docs/evidence/request-response-log.txt`](docs/evidence/request-response-log.txt) |
| Test output (129 tests) | [`docs/evidence/test-output.txt`](docs/evidence/test-output.txt) |
| Validation report and case index | [`docs/VALIDATION.md`](docs/VALIDATION.md) |
| LinkedIn post (draft only, not published) | [`docs/LINKEDIN_POST.md`](docs/LINKEDIN_POST.md) |
| Environment template | [`.env.example`](.env.example) |

---

## Contents

1. [What was built](#1-what-was-built)
2. [Tools and stack](#2-tools-and-stack)
3. [Quick start](#3-quick-start)
4. [Synthetic practice accounts](#4-synthetic-practice-accounts)
5. [Configuration](#5-configuration)
6. [API conventions](#6-api-conventions)
7. [Endpoints](#7-endpoints)
8. [Access control matrix](#8-access-control-matrix)
9. [Validation rules](#9-validation-rules)
10. [Booking status workflow](#10-booking-status-workflow)
11. [Original-to-output workflow](#11-original-to-output-workflow)
12. [Validation and evidence](#12-validation-and-evidence)
13. [Project structure](#13-project-structure)
14. [Assumptions and design decisions](#14-assumptions-and-design-decisions)
15. [Limitations and possible next steps](#15-limitations-and-possible-next-steps)
16. [Security and submission hygiene](#16-security-and-submission-hygiene)
17. [npm scripts](#17-npm-scripts)
18. [Submission checklist mapping](#18-submission-checklist-mapping)

---

## 1. What was built

- **Services (listings) CRUD** seeded from `data/input/practice-data.csv`: public read access,
  provider/admin create-update-delete with ownership checks, automatic `LISTING-NNNN` identifiers.
- **Bookings (service requests)** — a clearly labeled synthetic domain added for this task: customers
  request an `open` listing, the booking snapshots provider/category/price, a status workflow records
  an audit trail, and listings with active bookings cannot be deleted.
- **Users and authentication**: `customer`, `provider` and `admin` roles; registration, login with
  scrypt-hashed passwords, and HS256 JWT bearer tokens.
- **Input validation** for every body, query string and path identifier, returning stable,
  human-readable field-level errors.
- **Access controls** on role, ownership and record scope (customers see only their bookings,
  providers only their listings and bookings, admins manage everything within integrity rules).
- **Persistence** in a local JSON datastore (`data/db.json`, generated and gitignored) reloaded on
  restart; a missing datastore is auto-seeded from the CSV.
- **Reproducible evidence**: 129 automated tests, 44 scripted validation cases with a plain-text
  request/response log, and a filled copy of the supplied validation template.

---

## 2. Tools and stack

| Tool / package | Version | Used for |
| --- | --- | --- |
| Node.js | v24.21.0 (requires ≥ 20) | Runtime, built-in `node:test`, `fetch`, `node:crypto` |
| npm | 11.21.1 | Dependency management and scripts |
| `express` | 5.3.0 | HTTP routing, middleware, JSON parsing |
| `jsonwebtoken` | 9.0.3 | Signing and verifying HS256 access tokens |
| `dotenv` | 18.0.10 | Loading optional `.env` configuration |
| `cors` | 2.8.6 | Configurable CORS response headers |
| Git | 2.48.1 | Local version control (optional for running) |

No database server, no external API, no paid service and no secret key is required. Password hashing
uses Node's built-in `crypto.scryptSync`; tests and the evidence script use only built-in modules.

---

## 3. Quick start

Run from the project root (`D:\Programming\Task - Project\Task2` on the original machine):

```powershell
npm install                 # restore dependencies from package-lock.json
Copy-Item .env.example .env # optional - the defaults work for local practice
npm run seed                # build data/db.json from data/input/practice-data.csv
npm start                   # http://localhost:4000
```

`npm start` also auto-seeds `data/db.json` if it is missing, so `npm run seed` is only needed for an
explicit reset. Stop the server before re-seeding: the running process keeps the datastore in memory.

Check that it is running:

```powershell
Invoke-RestMethod http://localhost:4000/health
```

Log in as a seeded provider and update one of their listings:

```powershell
$login = Invoke-RestMethod -Method Post -Uri http://localhost:4000/api/v1/auth/login `
  -ContentType 'application/json' `
  -Body '{"email":"provider.a@example.test","password":"PracticePass!123"}'
$token = $login.data.token

Invoke-RestMethod -Method Patch -Uri http://localhost:4000/api/v1/services/LISTING-0008 `
  -Headers @{ Authorization = "Bearer $token" } `
  -ContentType 'application/json' `
  -Body '{"price":50}'
```

The same login with curl:

```bash
curl -s http://localhost:4000/health
curl -s -X POST http://localhost:4000/api/v1/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"customer.one@example.test","password":"PracticePass!123"}'
```

Run every check and regenerate all evidence in one command:

```powershell
npm run verify              # seed -> 129 tests (captured) -> 44 evidence cases (captured)
```

See [§12](#12-validation-and-evidence) and [`docs/VALIDATION.md`](docs/VALIDATION.md) for what the
evidence contains.

---

## 4. Synthetic practice accounts

These accounts are **fictional** (`example.test` is a reserved, non-deliverable domain). They exist
so a reviewer can exercise each role locally. The shared password is a practice-only value, not a
real credential; the datastore stores only a random salt and scrypt hash for each user.

| User ID | Role | Email | Provider account | Can do |
| --- | --- | --- | --- | --- |
| `USR-0001` | `admin` | `admin@example.test` | — | Everything an admin may do (see [§8](#8-access-control-matrix)) |
| `USR-0002` | `provider` | `provider.a@example.test` | `Provider A` | Manage own listings (4 seeded), view/manage bookings addressed to Provider A |
| `USR-0003` | `provider` | `provider.b@example.test` | `Provider B` | Same, for Provider B (10 seeded listings) |
| `USR-0004` | `provider` | `provider.c@example.test` | `Provider C` | Same, for Provider C (10 seeded listings) |
| `USR-0005` | `customer` | `customer.one@example.test` | — | Create bookings, view/cancel own bookings, edit own name/password |
| `USR-0006` | `customer` | `customer.two@example.test` | — | Same, as a second independent customer |

**Shared practice password for all six seeded accounts:** `PracticePass!123`

- Provider accounts are linked to listings through `provider_name` matching the CSV `provider` value
  (`Provider A`, `Provider B`, `Provider C`), compared case-insensitively and stored in canonical casing.
- Login normalises email case and surrounding whitespace. New accounts registered through the API
  receive IDs `USR-0007`, `USR-0008`, …; only `customer` and `provider` can self-register.
- `npm run seed` prints this table (without password hashes) to the terminal.

---

## 5. Configuration

Copy `.env.example` to `.env` (gitignored) and adjust as needed. All values have local-practice defaults.

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `4000` | HTTP port (integer 1–65535; values below 1024 produce a warning) |
| `NODE_ENV` | `development` | `development`, `test` or `production` |
| `JWT_SECRET` | placeholder → dev fallback | HS256 signing secret. In production a real secret of **≥ 32 characters** is mandatory; the placeholder or anything shorter stops startup |
| `JWT_EXPIRES_IN` | `1h` | Token lifetime, e.g. `30m`, `1h`, `1d` |
| `DATA_FILE` | `./data/db.json` | JSON datastore path; relative paths resolve from the project root |
| `CORS_ORIGIN` | `*` | `*` or a comma-separated list of allowed origins |
| `LOG_REQUESTS` | `true` | One-line access log per request (off by default when `NODE_ENV=test`) |

Notes:

- In development/test, if `JWT_SECRET` is missing or still the `.env.example` placeholder, the app
  uses a built-in **local-practice-only** fallback and prints a warning on startup. Never rely on it
  outside local practice.
- Generate a long random local secret with:
  `node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"`
- `data/db.json` is generated state and is **not** committed. Delete it or run `npm run seed` to reset.
- `npm run seed` recreates the datastore from scratch; any local bookings or registered users are replaced.

---

## 6. API conventions

- **Base path:** `http://localhost:4000/api/v1` (JSON over HTTP; local use only — no TLS).
- **Request bodies:** `Content-Type: application/json` is required on `POST`/`PATCH` routes with a
  body; maximum size **100 kb**. Malformed JSON → `400 INVALID_JSON`. Arrays are rejected as
  `VALIDATION_ERROR` on `_body`; JSON primitives (`"text"`, `123`) are rejected by the strict parser.
- **Field names:** snake_case, matching the supplied CSV (`listing_id`, `provider`, `category`,
  `price`, `status`).
- **IDs:** `LISTING-NNNN`, `BOOKING-NNNN`, `USR-NNNN` (four digits). A malformed path identifier is a
  `400 VALIDATION_ERROR`; a well-formed but unknown identifier is `404 NOT_FOUND`.
- **Sorting:** every list is ordered ascending by its identifier.

### Response envelope

```json
{ "data": { "listing_id": "LISTING-0001", "provider": "Provider C", "category": "Electronics", "price": 352, "status": "open", "created_at": "…", "updated_at": "…" } }
```

List responses add pagination metadata:

```json
{
  "data": [],
  "meta": { "page": 1, "limit": 10, "total": 24, "total_pages": 3 }
}
```

`page` defaults to `1`; `limit` defaults to `10` and is capped at `50`. `total_pages` is
`ceil(total / limit)` (so `0` when there are no matches). A page past the end returns `data: []` with
unchanged metadata.

Errors always use the same shape, and `request_id` matches the `X-Request-Id` response header:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed.",
    "details": [{ "field": "price", "message": "price must be between 1 and 10000 (received -10)." }]
  },
  "request_id": "7eedfc9c-0688-4741-aa8c-2d1e2ab8145f"
}
```

### Status and error codes

| HTTP | `error.code` | When it is returned |
| --- | --- | --- |
| 400 | `VALIDATION_ERROR` | Body, query or path identifier fails validation; `details` lists each `field` and `message` |
| 400 | `INVALID_JSON` | Request body is malformed JSON (or a JSON primitive body) |
| 400 | `BAD_REQUEST` | Other client body errors from the parser |
| 401 | `AUTH_REQUIRED` | Missing or malformed `Authorization` header |
| 401 | `INVALID_TOKEN` | Bad signature, wrong algorithm/issuer/audience, expired token, or the user no longer exists |
| 401 | `INVALID_CREDENTIALS` | Login with an unknown email or a wrong password (same generic message for both) |
| 403 | `FORBIDDEN` | Authenticated, but the role, ownership or requested action is not allowed |
| 404 | `NOT_FOUND` | Unknown route or unknown record |
| 409 | `CONFLICT` | Duplicate value, state/workflow rule or record-integrity protection |
| 413 | `PAYLOAD_TOO_LARGE` | Body larger than 100 kb |
| 415 | `UNSUPPORTED_MEDIA_TYPE` | Body route without `application/json` (or unsupported charset/encoding) |
| 500 | `INTERNAL_ERROR` | Unexpected server error; details are logged server-side only |

### Headers

- Every response carries `X-Request-Id` (a safe incoming value is echoed, otherwise a UUID is generated)
  and basic security headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`,
  `Referrer-Policy: no-referrer`, `Cache-Control: no-store`. `X-Powered-By` is disabled.
- `201 Created` responses include `Location: /api/v1/<resource>/<id>`.
- `401` responses include `WWW-Authenticate: Bearer`.
- `DELETE` returns `204 No Content` with an empty body.
- CORS is controlled by `CORS_ORIGIN`; allowed headers are `Content-Type`, `Authorization`,
  `X-Request-Id`; exposed headers are `Location`, `X-Request-Id`, `WWW-Authenticate`.

---

## 7. Endpoints

### 7.1 Service index and health

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/` | Public | API name, version, practice notice and resource list |
| `GET` | `/health` | Public | Liveness check: `{ data: { status: "ok", timestamp, uptime_seconds } }` |

### 7.2 Authentication

| Method | Path | Access | Body | Success |
| --- | --- | --- | --- | --- |
| `POST` | `/api/v1/auth/register` | Public | `name`, `email`, `password`, `role`, optional `provider_name` | `201` + `{ data: { user, token, token_type: "Bearer", expires_in } }` |
| `POST` | `/api/v1/auth/login` | Public | `email`, `password` | `200` with the same payload |
| `GET` | `/api/v1/auth/me` | Authenticated | — | `200` + `{ data: user }` |

Registration rules: `role` must be `customer` or `provider` (`admin` cannot be self-registered);
`provider_name` is required when `role` is `provider` and rejected for customers. Duplicate email →
`409 An account with this email already exists.`; duplicate provider name (case-insensitive) →
`409 A provider named '<name>' is already registered.` Login failures return the same
`401 INVALID_CREDENTIALS` / `Invalid email or password.` for unknown emails and wrong passwords.

### 7.3 Services (listings)

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/services` | Public | List/filter listings (`category`, `status`, `provider`, `page`, `limit`) |
| `GET` | `/api/v1/services/:id` | Public | Get one listing |
| `POST` | `/api/v1/services` | Provider (own account only) or admin | Create a listing; `201` + `Location` |
| `PATCH` | `/api/v1/services/:id` | Owning provider or admin | Partially update `provider`, `category`, `price`, `status` |
| `DELETE` | `/api/v1/services/:id` | Owning provider or admin | Delete a listing with no active bookings; `204` |

Notes:

- `GET /services` filters: `category` and `provider` are exact, case-insensitive matches; `status`
  is `open`, `pending` or `closed`. All three are optional and combinable. Unknown query parameters
  are rejected.
- `POST /services` body: `provider` (required; must reference a registered provider account),
  `category`, `price`, `status` (all required), optional `listing_id` (`LISTING-NNNN`).
  When `listing_id` is omitted the server assigns the next identifier (`LISTING-0025` on a fresh seed);
  an explicit ID advances the counter so later auto IDs never collide. A provider may only create
  listings for their own `provider_name`; an admin may create for any registered provider.
- `PATCH /services/:id` accepts any non-empty subset of `provider`, `category`, `price`, `status`.
  `listing_id` is immutable (sending it is an unknown-field error). Providers cannot reassign a
  listing to another provider (`403`); admins can. Ownership follows the listing after reassignment.
- `DELETE /services/:id` returns `409` while the listing has any booking in `pending` or `confirmed`.
  Historical bookings (`cancelled`, `rejected`, `completed`) keep their snapshot after deletion.
- Unknown fields such as `owner`, `created_at` or `listing_id` (on PATCH) are rejected with `400`.

### 7.4 Bookings (service requests)

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `POST` | `/api/v1/bookings` | Customer only | Request an `open` listing; `201` + `Location` |
| `GET` | `/api/v1/bookings` | Authenticated, scoped by role | List bookings (`status`, `listing_id`, `page`, `limit`) |
| `GET` | `/api/v1/bookings/:id` | Booking's customer, its provider, or admin | Get one booking |
| `PATCH` | `/api/v1/bookings/:id` | Customer (cancel only), its provider, or admin | Change `status` subject to the workflow |

Booking object: `booking_id`, `listing_id`, `customer_id`, `provider`, `category`, `price`, `note`,
`status`, `status_history` (each entry `{ status, changed_by, changed_at }`), `created_at`, `updated_at`.

- `POST /bookings` body: `listing_id` (required) and optional `note` (1–500 characters). The listing
  must exist (`404`) and be `open` (`409` otherwise). A customer may have only one active
  (`pending` or `confirmed`) booking per listing (`409`); after a booking is cancelled, rejected or
  completed, the same customer may request the listing again. `provider`, `category` and `price` are
  snapshotted from the listing at request time; `note` is stored as `null` when omitted. The new
  booking starts as `pending` with one `status_history` entry.
- `GET /bookings` scoping: customers see only their own bookings; providers see bookings whose
  `provider` snapshot equals their `provider_name`; admins see all. Filters are applied after scoping.
- `PATCH /bookings/:id` body: `{ "status": "…" }`. Ownership/scope is checked before role and
  transition rules. See [§10](#10-booking-status-workflow). Successful changes append to
  `status_history` with the acting `user_id`. Bookings cannot be deleted through the API.

### 7.5 Users

| Method | Path | Access | Description |
| --- | --- | --- | --- |
| `GET` | `/api/v1/users` | Admin only | List users (`role`, `page`, `limit`); never returns password data |
| `GET` | `/api/v1/users/:id` | The user themself or admin | Get one user profile |
| `PATCH` | `/api/v1/users/:id` | Self (name/password) or admin | Update `name`, `password`; admins may also change `role`, `provider_name` |
| `DELETE` | `/api/v1/users/:id` | Admin only | Delete an unreferenced, non-self account; `204` |

User object: `user_id`, `name`, `email`, `role`, `provider_name` (`null` unless provider),
`created_at`, `updated_at`. `password_hash` and `password_salt` are never returned by any route.

`PATCH /users/:id` rules:

- A non-admin can only edit themself (`403 You can only update your own user profile.`), and only
  `name` and/or `password`. Sending `role` or `provider_name` as a non-admin →
  `403 Only admins can change role or provider_name.` (even for a provider editing themself).
- Admins cannot change their own role → `409 Admins cannot change their own role.`
- At least one admin must always remain → `409 At least one admin account must remain.`
- A provider that still owns listings or is referenced by bookings cannot be demoted (`409`), and
  cannot be renamed (`409`); both messages state the listing and booking counts.
- Promoting a user to `provider` requires `provider_name` (`400`); `provider_name` is rejected when
  the resulting role is not `provider` (`400`); duplicate `provider_name` (case-insensitive) → `409`.
- When a provider is demoted, `provider_name` is cleared to `null`.
- Role changes and password changes take effect on the user's next request because the account is
  reloaded from the datastore on every authenticated request.

`DELETE /users/:id` is blocked with `409` when the target is the caller
(`Admins cannot delete their own account.`), the last admin, a provider that owns listings, a
provider referenced by bookings, or any user referenced by bookings as a customer. Records are kept
for audit instead of being cascade-deleted. A deleted user's existing token is rejected with
`401 INVALID_TOKEN` on the next request.

---

## 8. Access control matrix

Authentication uses `Authorization: Bearer <JWT>`. The token carries only the user ID as `sub`; on
every request the middleware verifies signature (HS256), issuer, audience and expiry, then reloads
the user from the datastore. **The stored role is authoritative** — a token cannot grant a role and a
changed role applies immediately.

| Action | Anonymous | Customer | Provider | Admin |
| --- | --- | --- | --- | --- |
| Register / log in | ✅ | — | — | — |
| List / get services | ✅ | ✅ | ✅ | ✅ |
| Create service | ❌ `401` | ❌ `403` | ✅ only for own `provider_name` | ✅ for any registered provider |
| Update / delete service | ❌ `401` | ❌ `403` | ✅ only own listings; cannot reassign provider | ✅ any listing; may reassign provider |
| Read own profile (`/auth/me`) | ❌ `401` | ✅ | ✅ | ✅ |
| Create booking | ❌ `401` | ✅ | ❌ `403` | ❌ `403` |
| List bookings | ❌ `401` | ✅ own only | ✅ addressed to own provider account | ✅ all |
| Get booking | ❌ `401` | ✅ own only | ✅ addressed to own provider account | ✅ any |
| Change booking status | ❌ `401` | ✅ own only, only → `cancelled` | ✅ addressed to them only, targets `confirmed` / `rejected` / `completed` / `cancelled` | ✅ any, same targets |
| List all users | ❌ `401` | ❌ `403` | ❌ `403` | ✅ |
| Get user | ❌ `401` | self only | self only | ✅ any |
| Update user | ❌ `401` | self: `name` / `password` only | self: `name` / `password` only | ✅ `name` / `password` for anyone; `role` / `provider_name` with integrity rules |
| Delete user | ❌ `401` | ❌ `403` | ❌ `403` | ✅ only unreferenced, non-self accounts |

Implementation notes:

- Role gates run in middleware (`authorize(...)`); ownership and record-state rules run in the
  controllers after the target record is loaded and validated.
- Providers are matched to listings by `provider === user.provider_name` using the stored canonical names.
- A valid token for a deleted user is rejected because the user lookup fails; a validly signed token
  can never point at a nonexistent user.
- 401 responses include `WWW-Authenticate: Bearer`; 403 responses distinguish role errors ("This
  action requires…"), ownership errors (listing/booking/profile specific) and action limits.

---

## 9. Validation rules

The single source of truth is [`src/validation/schemas.js`](src/validation/schemas.js) with the generic
engine in [`src/validation/validator.js`](src/validation/validator.js). Rules below mirror that code.

### General behaviour

- **Strict JSON types in bodies** — `"350"` is not accepted for `price`; no silent coercion. Numeric
  query parameters (`page`, `limit`) are the only values coerced from strings.
- **No invented or silently replaced values** — missing required fields produce errors; `null` is
  rejected for typed fields; an omitted optional `note` is stored as `null` and reported as such.
- **Unknown fields are rejected** with the allowed-field list (typos and mass-assignment attempts fail).
- **Text handling** — strings are trimmed before validation unless noted; `email` is also lowercased.
  Empty strings fail. Names/categories/notes must not contain control characters.
- **PATCH bodies** — at least one allowed field is required, otherwise `400` with detail on `_body`.
- **All failing fields are reported together** in `details`, in schema order, followed by unknown fields.

### Body rules

| Route | Field | Rule |
| --- | --- | --- |
| `POST /auth/register` | `name` | Required string, 2–80 chars, no control chars |
| | `email` | Required string, trimmed + lowercased, 6–254 chars, must look like `name@domain.tld` |
| | `password` | Required string, **not trimmed**, 8–72 chars, at least one letter and one digit |
| | `role` | Required enum: `customer`, `provider` (admin self-registration rejected) |
| | `provider_name` | Optional string, 2–80 chars, pattern `^[A-Za-z0-9][A-Za-z0-9 .&'-]*$`; required for `provider`, forbidden for `customer`; unique among providers |
| `POST /auth/login` | `email` | Required string, trimmed + lowercased, 3–254 chars |
| | `password` | Required string, **not trimmed**, 1–200 chars |
| `POST /services` | `listing_id` | Optional string matching `^LISTING-\d{4}$`; must not already exist (`409`) |
| | `provider` | Required string, 2–80 chars, same provider-name pattern, must reference a registered provider account |
| | `category` | Required string, 2–50 chars, no control chars |
| | `price` | Required JSON **number**, 1–10000, at most 2 decimal places |
| | `status` | Required enum: `open`, `pending`, `closed` |
| `PATCH /services/:id` | `provider` | Optional; same rules as create; providers may only send their own provider name, admins may reassign |
| | `category` | Optional string, 2–50 chars, no control chars |
| | `price` | Optional number, 1–10000, at most 2 decimal places |
| | `status` | Optional enum: `open`, `pending`, `closed` |
| | `listing_id`, others | Not allowed (`Unknown field`) — the identifier is immutable |
| `POST /bookings` | `listing_id` | Required string matching `^LISTING-\d{4}$`; must exist (`404`) and be `open` (`409`) |
| | `note` | Optional string, 1–500 chars, no control chars |
| `PATCH /bookings/:id` | `status` | Required enum: `pending`, `confirmed`, `rejected`, `cancelled`, `completed` (then role/workflow checks apply) |
| `PATCH /users/:id` | `name` | Optional string, 2–80 chars, no control chars |
| | `password` | Optional string, not trimmed, 8–72 chars, at least one letter and one digit |
| | `role` | Optional enum: `customer`, `provider`, `admin` (admins only; integrity rules apply) |
| | `provider_name` | Optional string, 2–80 chars, provider-name pattern, unique (admins only; role rules apply) |

### Query and path rules

| Route | Parameter | Rule |
| --- | --- | --- |
| `GET /services` | `category` | Optional string, 2–50 chars, no control chars (exact, case-insensitive filter) |
| | `status` | Optional enum: `open`, `pending`, `closed` |
| | `provider` | Optional string, 2–80 chars, provider-name pattern (exact, case-insensitive filter) |
| `GET /bookings` | `status` | Optional enum: `pending`, `confirmed`, `rejected`, `cancelled`, `completed` |
| | `listing_id` | Optional string matching `^LISTING-\d{4}$` |
| `GET /users` | `role` | Optional enum: `customer`, `provider`, `admin` |
| All list routes | `page` | Optional integer ≥ 1 (max 100000), default 1 |
| | `limit` | Optional integer 1–50, default 10 |
| All list routes | any other key | Rejected (`Unknown query parameter(s) supplied.`) |
| `/services/:id`, `/bookings/:id`, `/users/:id` | path ID | Must match `LISTING-NNNN`, `BOOKING-NNNN`, `USR-NNNN` respectively (`400` otherwise; `404` when well-formed but missing) |

### Example error messages

```text
400 VALIDATION_ERROR   price is required.
400 VALIDATION_ERROR   price must be a number (received string).
400 VALIDATION_ERROR   price must be between 1 and 10000 (received -10).
400 VALIDATION_ERROR   price must have at most 2 decimal places (received 12.345).
400 VALIDATION_ERROR   status must be one of: open, pending, closed.
400 VALIDATION_ERROR   Unknown field 'owner'. Allowed fields: listing_id, provider, category, price, status.
400 VALIDATION_ERROR   provider must reference a registered provider account. Registered providers: Provider A, Provider B, Provider C.
400 VALIDATION_ERROR   role must be one of: customer, provider (admin accounts cannot be self-registered).
400 INVALID_JSON       Request body contains malformed JSON.
415 UNSUPPORTED_MEDIA_TYPE  Content-Type must be application/json for requests with a body.
```

---

## 10. Booking status workflow

New bookings always start as `pending`. A booking's status is changed only through
`PATCH /api/v1/bookings/:id`.

| Current status | Allowed next statuses | Terminal? |
| --- | --- | --- |
| `pending` | `confirmed`, `rejected`, `cancelled` | No |
| `confirmed` | `completed`, `cancelled` | No |
| `rejected` | — | Yes |
| `cancelled` | — | Yes |
| `completed` | — | Yes |

Who may set which target status:

| Role | Targets allowed (after ownership checks) | Notes |
| --- | --- | --- |
| `customer` | `cancelled` only | Only on their own bookings |
| `provider` | `confirmed`, `rejected`, `completed`, `cancelled` | Only on bookings addressed to their own provider account |
| `admin` | `confirmed`, `rejected`, `completed`, `cancelled` | Any booking |

- `pending` is never an accepted target — setting it returns `403` for every role.
- A role/target not permitted returns `403`; an invalid transition for a permitted target returns
  `409` and lists the allowed next statuses; changing a terminal booking returns `409`.
- Every accepted change appends `{ "status", "changed_by", "changed_at" }` to `status_history`.
- `pending` and `confirmed` count as **active** bookings: they block deletion of the listing and
  count toward the one-active-booking-per-customer-and-listing rule.
- Booking `provider`, `category` and `price` are snapshots; later edits to the listing do not change
  existing bookings. `listing_id` is kept even after the listing is deleted.

---

## 11. Original-to-output workflow

### 11.1 Supplied inputs and integrity

The supplied files were copied byte-for-byte into the repository and are never edited by any script.
Their SHA-256 hashes are checked by the automated tests (`tests/seed-config.test.js`).

| Repository file | Bytes | SHA-256 | Purpose |
| --- | ---: | --- | --- |
| `data/input/practice-data.csv` | 1116 | `4918b8d5149a8c3057063be5be3ad4080e14bac600bcd335fafcd53360895a3e` | **Primary input.** 24 records × 5 fields; the only source of seeded listings |
| `data/input/data-dictionary.csv` | 297 | `dece38c62f8326f06fbe610b66fe119cd39bba441ad7e13849978f23c8d1bcec` | Supplied field dictionary (`field,example,meaning_or_unit`) |
| `data/input/mock-input.json` | 3403 | `615140a0decf2422a93f4df5bba7b603b0cd15ce15b504bffb0c0a841c370cd1` | Supplied companion JSON of the same 24 listings; cross-checked against the CSV, **not** used as the seed source |
| `docs/validation-template.csv` | 140 | `559469c6637a84f024cab3552f16cf0371316e75826635384aa369fcbcae8f7e` | Supplied validation template, kept unchanged |

Verify the hashes yourself (PowerShell):

```powershell
Get-FileHash data/input/practice-data.csv, data/input/data-dictionary.csv, data/input/mock-input.json, docs/validation-template.csv -Algorithm SHA256
```

The supplied dictionary describes all five values as fictional practice values; `listing_id` is text
and must be preserved (including leading zeros). The companion `mock-input.json` parses to exactly
the same 24 records as the CSV — a test asserts this deep equality.

### 11.2 From supplied CSV to running API

1. **Read and validate the CSV** — `parsePracticeCsv()` in `src/data/seed.js` requires the exact header
   `listing_id,provider,category,price,status`, exactly five columns per row, unique `LISTING-NNNN`
   identifiers, non-empty provider/category, a numeric price within 1–10000 and status in
   `open, pending, closed`. Any violation raises a specific error; nothing is guessed or silently
   repaired. Quoted fields, escaped quotes, CRLF line endings and a UTF-8 BOM are handled.
2. **Seed the datastore** — `npm run seed` (or first startup with no `data/db.json`) copies the five
   supplied fields unchanged, adds server-generated `created_at` / `updated_at`, creates six synthetic
   users with salted scrypt hashes, initialises counters and records `meta.source_sha256`. The JSON
   file is written atomically (temp file + rename).
3. **Serve the API** — `npm start` loads the datastore into memory and mounts the routes in
   `src/routes/index.js` under `/api/v1`. Every successful mutation is persisted back to `data/db.json`.
4. **Validate** — `npm test` runs 129 automated tests against isolated temporary datastores;
   `npm run evidence` seeds another temporary datastore and runs T01–T44 against a live loopback server.
5. **Document** — this README, `docs/VALIDATION.md`, the filled register, the raw logs and the
   LinkedIn draft. `npm run verify` performs steps 2, 4 and the evidence capture in one command.

### 11.3 Field mapping — supplied CSV → API / datastore

| Supplied column | API field | Type / unit | Handling |
| --- | --- | --- | --- |
| `listing_id` | `listing_id` | string, `LISTING-NNNN` | Preserved as text with leading zeros; unique; immutable after creation |
| `provider` | `provider` | string (provider display name) | Stored in canonical registered spelling, matched case-insensitively to a provider account |
| `category` | `category` | string (free text in supplied data) | Preserved; validated 2–50 chars for new/edited values |
| `price` | `price` | number, **practice credits** (fictional unit per the data dictionary) | Preserved as a JSON number; validated 1–10000 with at most 2 decimals for new/edited values |
| `status` | `status` | enum `open`, `pending`, `closed` | Preserved; validated enum |

Values observed from the actual seed run (`npm run seed`, also in `docs/evidence/seed-output.txt`):

```text
total   : 24
status  : closed=4, open=11, pending=9
category: Accessories=1, Electronics=13, Home=7, Office=3
provider: Provider A=4, Provider B=10, Provider C=10
price   : min=42 max=472 (practice credits)
next ID : LISTING-0025
```

### 11.4 Sample record — input and output

Supplied row (`data/input/practice-data.csv`, line 2):

```csv
LISTING-0001,Provider C,Electronics,352,open
```

`GET http://localhost:4000/api/v1/services/LISTING-0001` → `200 OK`:

```json
{
  "data": {
    "listing_id": "LISTING-0001",
    "provider": "Provider C",
    "category": "Electronics",
    "price": 352,
    "status": "open",
    "created_at": "2026-12-30T08:55:00.000Z",
    "updated_at": "2026-12-30T08:55:00.000Z"
  }
}
```

(`created_at`/`updated_at` are the actual seed time of your run; the example above shows the format.)

### 11.5 What was added or changed, and why

- **Nothing in the supplied 24 × 5 cells was changed, reordered, dropped or filled in.** The five
  fields keep their names, types and values; listing order follows `listing_id` ascending, which is
  the CSV order.
- **Added `created_at` and `updated_at`** to listings as bookkeeping metadata — they are not
  replacements for any supplied field.
- **Added synthetic domain records not present in the CSV**: six practice users (clearly labeled,
  `@example.test`), and booking records created at runtime. Bookings exist so the task can demonstrate
  access-controlled create/read/update workflows and record integrity. They are labeled synthetic in
  the API metadata and never presented as supplied data.
- **Added `provider_name` linking**: the CSV's `provider` strings (`Provider A/B/C`) become registered
  provider accounts during seeding so ownership rules can be enforced.
- **Added a JSON datastore** (`data/db.json`, gitignored) because the supplied input is a static CSV;
  the datastore is a reproducible derivative of it plus synthetic users. Re-running `npm run seed`
  restores the initial state exactly.
- **`mock-input.json` was not used as input**; it was retained unchanged as supplied reference and is
  used to cross-check the CSV parse in tests.

---

## 12. Validation and evidence

Full details, the 44-case register and selected transcripts are in [`docs/VALIDATION.md`](docs/VALIDATION.md).

| Layer | Command | Result (last run) | Where the evidence is |
| --- | --- | --- | --- |
| Automated tests | `npm test` / `npm run test:evidence` | **129 / 129 passed** across 7 files (≈ 6 s) | `docs/evidence/test-output.txt` |
| Scripted HTTP evidence | `npm run evidence` | **44 / 44 cases passed** (141 checks) | `docs/evidence/request-response-log.txt` |
| Filled validation register | written by `npm run evidence` | 44 rows, all `PASS` | `docs/validation-results.csv` |

The supplied validation template asks for three kinds of case. All three are covered, plus many more:

| Required kind | Example case | Expected | Observed | Evidence |
| --- | --- | --- | --- | --- |
| Normal input | **T01** — seeded customer logs in | `200`, three-part Bearer token, profile without password data | `200`; `token_type=Bearer`; JWT parts=3; `USR-0005 role=customer`; no password fields | `[T01]` in request/response log |
| Missing / empty input | **T03** — `POST /services` with `{}` | `400 VALIDATION_ERROR` listing `provider`, `category`, `price`, `status` | `400`; details fields `[provider, category, price, status]`; e.g. `price is required.` | `[T03]` in request/response log |
| Constraint violation | **T04** — `POST /services` with `price: -10` | `400 VALIDATION_ERROR`; price between 1 and 10000 | `400`; `price must be between 1 and 10000 (received -10).` | `[T04]` in request/response log |
| Access control | **T13** — Provider B patches Provider A's `LISTING-0008` | `403 FORBIDDEN`; listing unchanged | `403`; price still 42 in datastore | `[T13]` in request/response log |
| Ownership | **T25** — Customer Two cancels Customer One's booking | `403 FORBIDDEN`; booking unchanged | `403`; booking still `confirmed` | `[T25]` in request/response log |
| Workflow / integrity | **T30** — delete listing with an active booking | `409 CONFLICT` | `409`; "…1 active booking(s)…"; listing still exists | `[T30]` in request/response log |

Reproduce everything:

```powershell
npm run verify
```

This runs `npm run seed`, then the full test suite (saving `docs/evidence/test-output.txt`), then the
44 evidence cases (saving `docs/evidence/request-response-log.txt` and `docs/validation-results.csv`).
It exits non-zero if anything fails. Evidence requests use only synthetic accounts; JWTs and the
practice password are redacted in the log.

Coverage summary of the 44 cases: input shape and types (T03–T09, T33, T39–T41), authentication
(T01, T10, T11, T38), role/ownership enforcement (T12–T16, T21, T22, T25, T26, T35, T37), successful
owner/admin actions (T14, T15, T34), booking workflow and history (T17–T24, T27–T29, T31, T44),
record integrity (T30, T32, T44), admin user access (T36) and 404 handling (T42, T43). The automated
suite adds duplicate e-mail checks, password rules, boundary values, malformed identifiers, expired
and wrongly signed tokens, multi-admin protections, persistence across restarts and more.

---

## 13. Project structure

```text
.
├── .env.example                 # environment template (placeholders only)
├── .gitignore                   # ignores node_modules, .env, data/db.json
├── package.json                 # scripts and dependencies
├── package-lock.json            # locked dependency tree
├── README.md                    # this document
├── data/
│   ├── input/
│   │   ├── practice-data.csv    # supplied input, unchanged (24 listings)
│   │   ├── data-dictionary.csv  # supplied field dictionary, unchanged
│   │   └── mock-input.json      # supplied JSON companion, unchanged (cross-check only)
│   └── db.json                  # generated runtime datastore (gitignored, recreated by seed)
├── docs/
│   ├── VALIDATION.md            # validation report, case register, transcripts
│   ├── validation-template.csv  # supplied template, unchanged
│   ├── validation-results.csv   # filled register (generated by npm run evidence)
│   ├── LINKEDIN_POST.md         # LinkedIn post draft (not published)
│   └── evidence/
│       ├── request-response-log.txt   # 44-case request/response log
│       ├── test-output.txt            # captured 129-test output
│       └── seed-output.txt            # captured seed summary
├── scripts/
│   ├── seed.js                  # npm run seed
│   ├── test-evidence.js         # npm run test:evidence (runs tests and saves their output)
│   └── evidence.js              # npm run evidence (T01–T44 log + validation-results.csv)
├── src/
│   ├── server.js                # entry point: .env, config, datastore, HTTP listener
│   ├── app.js                   # Express app factory, middleware, /health, API index
│   ├── config.js                # environment parsing, validation, warnings
│   ├── routes/index.js          # /api/v1 route table and middleware order
│   ├── controllers/
│   │   ├── authController.js    # register, login, me
│   │   ├── usersController.js   # list, get, update, delete users
│   │   ├── servicesController.js# list, get, create, update, delete listings
│   │   └── bookingsController.js# create, list, get, change status
│   ├── middleware/
│   │   ├── requestContext.js    # X-Request-Id and access log line
│   │   ├── auth.js              # Bearer verification, user reload, role gate
│   │   ├── validate.js          # JSON content-type gate, body/query validation
│   │   └── errorHandler.js      # JSON 404 and central error envelope
│   ├── validation/
│   │   ├── validator.js         # dependency-free schema validator
│   │   ├── schemas.js           # all field/query rules and enums
│   │   └── identifiers.js       # path ID format checks (400 vs 404)
│   ├── data/
│   │   ├── seed.js              # strict CSV parser, synthetic users, seed builder
│   │   └── store.js             # JSON datastore: load, auto-seed, atomic save, ID counters
│   └── lib/
│       ├── errors.js            # ApiError with status/code/details
│       ├── security.js          # scrypt hashing, JWT sign/verify
│       ├── serializers.js       # explicit public views (never password fields)
│       ├── pagination.js        # slice + meta
│       └── domain.js            # shared lookups (providers, services, bookings)
└── tests/
    ├── helpers.js               # isolated server harness + fetch client
    ├── public-services.test.js  # 22 tests
    ├── auth-access.test.js      # 20 tests
    ├── validation.test.js       # 24 tests
    ├── users.test.js            # 17 tests
    ├── bookings.test.js         # 31 tests
    ├── seed-config.test.js      # 14 tests
    └── persistence.test.js      # 1 test
```

---

## 14. Assumptions and design decisions

1. **Providers are identified by name in the supplied data.** The CSV has no provider table or
   numeric provider ID (`data-dictionary.csv` defines `provider` as a fictional practice value), so
   three synthetic provider accounts are seeded for `Provider A`, `Provider B` and `Provider C`.
   Listing ownership is matched case-insensitively and stored canonically. A real system would use a
   provider ID foreign key.
2. **All five supplied fields keep their names and values.** `price` is a JSON number in fictional
   "practice credits" because the dictionary gives no currency or unit; no currency symbol is added.
3. **Bookings are an added synthetic domain.** The brief asks for a service marketplace with input
   checks and access controls, but the CSV only describes listings. Booking requests give customers,
   providers and admins a meaningful workflow to exercise; they are documented as synthetic.
4. **Bookings snapshot `provider`, `category` and `price`.** Historical requests stay meaningful if a
   listing is edited or deleted; `status_history` provides an audit trail.
5. **Creating a booking does not change the listing's `status`.** Listing status remains a value the
   owning provider/admin controls; booking lifecycle is tracked separately.
6. **Listing deletion is blocked while active bookings exist** (`pending`/`confirmed`), but allowed
   once all are `cancelled`/`rejected`/`completed`; booking records are never cascade-deleted.
7. **Catalog and admin scope.** Only `customer` and `provider` may self-register; admin accounts come
   from the seed and can promote existing users. Admins can manage any listing but cannot change their
   own role, delete themselves, or remove the last admin.
8. **Strict validation over implicit fixing.** Types are not coerced in JSON bodies, unknown fields
   are rejected, and missing values are never silently replaced. Seeds fail loudly on malformed CSV.
9. **Stateless bearer auth with live authorization data.** HS256 JWT with `sub = user_id` (plus
   issuer, audience, expiry); the user record is reloaded on every request so role changes and
   deletions take effect immediately. No role is trusted from the token.
10. **JSON datastore instead of a database.** Task 02 focuses on Express routing, validation and
    access control; a JSON file keeps setup to `npm install` with no external service or credentials.
    Writes are atomic (temp file + rename) and the store survives restarts.
11. **Local-only security defaults.** No `.env` is shipped; `.env.example` holds placeholders; the dev
    fallback JWT secret is labeled practice-only and production refuses to start without a strong secret.
12. **Auto-seeding on first start and explicit reset.** Starting with a missing datastore seeds it
    from the CSV automatically; `npm run seed` deliberately replaces it for a clean, reproducible state.
13. **Strict HTTP semantics.** JSON content type is required for bodies, JSON limit is 100 kb,
    `201` + `Location` on creates, `204` on deletes, one error envelope, request IDs on every response.
14. **Evidence is generated, never hand-written.** The CSV and log are produced by `npm run evidence`
    from real responses; any failing assertion makes the command exit non-zero.

---

## 15. Limitations and possible next steps

- **Not production-ready.** The JSON datastore is single-process and reloads the whole file into
  memory; it offers no cross-process locking, transactions or multi-instance consistency. Use a real
  database (e.g. MongoDB with Mongoose for a MERN stack, or PostgreSQL) before any real deployment.
- **No TLS.** Traffic is plain HTTP on localhost; tokens would need HTTPS in any networked environment.
  JWT secret is symmetric (HS256); production should also manage secret rotation.
- **No token revocation or logout.** Tokens remain valid until expiry even after a password change;
  there is no refresh-token flow, logout endpoint, rate limiting or account lockout.
- **Provider linking by display name.** Renames are blocked while any listing or booking references
  the provider, and reassigning a listing (admin only) does not rewrite existing booking snapshots.
- **Money type.** `price` uses a JavaScript number with a two-decimal check; real currency would
  call for integer minor units or a decimal type.
- **Booking scope.** No calendars, availability slots, payments, messaging, cancellation reasons,
  note editing or partial refunds — only the status workflow described above.
- **API contract format.** The README is the contract; there is no OpenAPI/Swagger document or
  Postman collection. No frontend is included (Task 02 covers the API layer).
- **Validation scope.** Rules are schema-based per field; there is no database-level constraint
  check beyond the single-process store, no antivirus/content sanitisation for free-text fields
  (they are JSON-encoded and never rendered as HTML by this API), and error messages are English-only.
- **Testing scope.** No load/performance testing, no coverage metric, no browser/CORS end-to-end test,
  no multi-process concurrency test. See `docs/VALIDATION.md` §7.
- **Possible next steps:** swap the store for MongoDB, add OpenAPI docs and a small React client,
  add refresh tokens and rate limiting, add availability/payment flows, and add CI running
  `npm run verify`.

---

## 16. Security and submission hygiene

- **No real credentials, secrets or personal data.** Every account uses the reserved `.test` domain
  and a documented practice password; `data-dictionary.csv` defines the supplied values as fictional.
- **No `.env` file is included.** Only `.env.example` with obvious placeholders. `.gitignore` excludes
  `.env`, `.env.*` (except `.env.example`), `node_modules/`, `data/db.json` and logs.
- **Passwords are stored only as salted scrypt hashes** (`password_salt` + `password_hash` in the
  gitignored datastore). Login and user serialization never expose them; tests assert this.
- **Login responses do not reveal whether an email exists** — both unknown email and wrong password
  return the same `401 INVALID_CREDENTIALS`; unknown-email attempts still spend comparable CPU time.
- **Tokens and passwords are redacted in the evidence log**, and access logs never contain request
  bodies or `Authorization` headers.
- **Defensive HTTP defaults:** `X-Powered-By` disabled, `nosniff`, frame denial, no-referrer,
  `Cache-Control: no-store`, JSON body capped at 100 kb, CORS restricted via configuration.
- **Mass-assignment protection:** unknown body fields (e.g. `role`, `owner`, `customer_id`,
  `status_history`) are rejected on endpoints where they are not updatable.
- **Synthetic labels everywhere:** dataset metadata (`meta.dataset`), seeded account names, booking
  notes in tests/evidence ("Practice …"), and the notice at the top of this README and the logs.
- **Nothing was published or pushed** by the preparation of this repository: no remote, no GitHub
  push, no LinkedIn post, no video upload. See the manual steps in §18.

---

## 17. npm scripts

| Script | Command | Purpose |
| --- | --- | --- |
| `npm start` | `node src/server.js` | Start the API on `PORT` (default 4000); auto-seeds a missing datastore |
| `npm run dev` | `node --watch src/server.js` | Same with automatic restart on source changes |
| `npm run seed` | `node scripts/seed.js` | Rebuild `data/db.json` from the CSV + synthetic users; prints counts and accounts |
| `npm test` | `node --test --test-reporter=spec "tests/*.test.js"` | Run the 129-test suite |
| `npm run test:evidence` | `node scripts/test-evidence.js` | Run the suite and save the exact output to `docs/evidence/test-output.txt` |
| `npm run evidence` | `node scripts/evidence.js` | Run T01–T44 over HTTP; write the request/response log and `docs/validation-results.csv` |
| `npm run verify` | `npm run seed && npm run test:evidence && npm run evidence` | Rebuild state and regenerate all evidence; exits non-zero on any failure |

If port 4000 is busy, set `PORT` in `.env` (for example `PORT=4100`) or in the environment before starting.

---

## 18. Submission checklist mapping

Based on the supplied **Submission Checklist** and **Task Brief**:

| Requirement | Status | Where |
| --- | --- | --- |
| API (Express routes with input checks and access controls) | ✅ | `src/`; endpoints §7, matrix §8, validation §9 |
| Working files open successfully; input and output files identifiable | ✅ | Inputs in `data/input/`; generated state `data/db.json`; outputs in `docs/` (plain text/CSV/JSON/Markdown) |
| README/report describes tools, steps, assumptions and limitations | ✅ | This README (§2, §3, §11, §14, §15) and `docs/VALIDATION.md` |
| At least three validation cases with expected, observed and evidence | ✅ (44 cases) | `docs/validation-results.csv`, `docs/evidence/request-response-log.txt`, `docs/VALIDATION.md` |
| Inputs, assumptions, setup and limitations documented for reproduction | ✅ | §3, §4, §5, §11, §14, §15; `npm run verify` reproduces all evidence |
| No passwords, API keys, real records or confidential files | ✅ | Synthetic `.test` accounts and practice-only password; no `.env`; `.gitignore`; redacted evidence log |
| Repository or shared link works and contains the deliverables | ⏳ **Manual step** | Not pushed. See instructions below |
| Screenshots or test logs readable; sample data labeled synthetic | ✅ | Plain-text logs in `docs/evidence/`; synthetic labels in README, logs and data |
| Do not mark a test as passed unless observed evidence supports it | ✅ | Results are generated by `npm run verify`; failing checks fail the command |

### Manual steps left for the submitter (not performed here)

1. **Push the repository** to GitHub (suggested public name `SWYNEX-Build-Express-API`). A local
   repository on branch `main` with an initial commit already exists, and **no remote is configured
   and nothing has been pushed**. Create the empty GitHub repository, then add the remote and push:
   ```powershell
   git remote add origin https://github.com/MohamedAshraf366/SWYNEX-Build-Express-API.git
   git push -u origin main
   ```
   Confirm `git status` shows a clean working tree and that `.env` and `data/db.json` are not tracked
   (both are gitignored). If you edit any files after the commit, commit them before pushing.
2. **Record a short walkthrough video** (optional but useful): `npm run verify`, `npm start`, a log-in,
   one 400 validation response and one 403 access-control response. Upload it and note the link.
3. **Publish the LinkedIn post** using the draft in [`docs/LINKEDIN_POST.md`](docs/LINKEDIN_POST.md):
   replace `<repo link>` and `<video link>`, mention `@SWYNEX Technologies`, keep `#SWYNEX #Internship`.
   The draft is intentionally **not published**.

---

*Prepared as Task 02 of the SWYNEX MERN Stack Development Internship. Fictional practice project —
not a real client engagement. Repository license: UNLICENSED (practice submission).*
