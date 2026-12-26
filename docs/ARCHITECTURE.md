# HostelHub System Architecture

## 1. High-Level Architecture Diagram

```mermaid
flowchart TD
  Client["React 19 SPA (Vite + Tailwind CSS 4 + TanStack Query + Leaflet)"]
  Nginx["Nginx Reverse Proxy (Frontend Container / Static + /api + /socket.io)"]
  Express["Express.js API Server (RequestId + Helmet + CORS + RateLimit + CSRF)"]
  Routes["Express Routes + express-validator"]
  Services["Service Layer (Auth, Hostel, Booking, Payment, Owner, Admin)"]
  Cache["In-Process TTL Cache (Featured / Trending / Recommendations)"]
  Socket["Socket.IO Server (Authenticated user:<id> rooms)"]
  Mongo["MongoDB 8.0 + Mongoose ODM (2dsphere GeoJSON + Transactions / Atomic Fallback)"]
  Razorpay["Razorpay Gateway / Dev Simulation Provider"]
  Cloudinary["Cloudinary Storage / Local Multer Disk Fallback"]
  SMTP["Nodemailer SMTP (Resend / Custom SMTP or jsonTransport Fallback)"]

  Client --> Nginx
  Nginx --> Express
  Nginx -. WebSocket .-> Socket
  Express --> Routes
  Routes --> Services
  Services --> Cache
  Services --> Mongo
  Services --> Socket
  Services --> Razorpay
  Services --> Cloudinary
  Services --> SMTP
```

## 2. Backend Layering

HostelHub separates HTTP transport concerns from domain logic:

- **Config & Environment ([env.js](../backend/config/env.js), [db.js](../backend/config/db.js))**: Validates required variables at startup, enforces stronger secrets and disables fallback in-memory MongoDB / payment simulation in `NODE_ENV=production`.
- **Middleware (`backend/middleware/`)**:
  - `requestId.js`: Attaches UUID `X-Request-Id` to requests and structured JSON logs.
  - `security.js`: Helmet headers, strict allowlisted CORS (`credentials: true`), and scoped rate limiters (`apiLimiter`, `authLimiter`, `loginLimiter`, `resendVerificationLimiter`).
  - `csrf.js`: Double-submit CSRF verification (`X-CSRF-Token` matching signed/issued `hh_csrf` cookie) for cookie-based refresh/logout routes.
  - `auth.js` & `authorize.js`: JWT verification + `tokenVersion` check + role guards (`student`, approved `owner`, `admin`).
  - `validate.js`: `express-validator` error formatting and MongoDB `ObjectId` format validation.
- **Routes -> Controllers -> Services -> Models**:
  - Controllers map validated HTTP payloads to service calls and return standardized envelopes via `apiResponse.js`.
  - Services encapsulate transactions, concurrency-safe room inventory deductions, payment verification/webhooks, recommendation scoring, owner analytics, and admin audit logging.
- **API Documentation ([openapi.js](../backend/docs/openapi.js))**: OpenAPI 3.0.3 schema exposed at `GET /api/docs.json` and interactive Swagger UI at `GET /api/docs`.

## 3. Critical Flows

### Authentication & Session Rotation

```mermaid
sequenceDiagram
  participant U as React Client
  participant A as Auth Controller/Service
  participant DB as MongoDB

  U->>A: POST /api/auth/login (email, password)
  A->>DB: Verify bcrypt hash + check lockUntil
  A->>DB: Store hashed RefreshSession (familyId)
  A-->>U: 200 Access JWT (15m) + HttpOnly hh_refresh cookie + hh_csrf cookie
  U->>A: POST /api/auth/refresh (Cookie + X-CSRF-Token)
  A->>DB: Verify tokenHash & detect reuse
  alt Token reused after rotation
    A->>DB: Revoke entire RefreshSession family
    A-->>U: 401 Session family revoked
  else Valid active session
    A->>DB: Mark old token replaced + issue rotated RefreshSession
    A-->>U: 200 New Access JWT + rotated hh_refresh cookie
  end
```

### Concurrency-Safe Booking & Payment Verification

1. `POST /api/bookings` validates dates/capacity, rejects duplicate overlapping active reservations, computes pricing strictly server-side from the database room rate, and atomically decrements `roomTypes.$.available` using a MongoDB transaction (or conditional atomic `findOneAndUpdate` fallback with `$gte: 1` guard when running standalone MongoDB without a replica set).
2. `POST /api/payments/orders` creates a Razorpay order (or explicitly flagged `dev_simulation` order in non-production when enabled) from the server-stored `Booking.totalPrice`.
3. `POST /api/payments/verify` and `POST /api/payments/webhook` verify HMAC-SHA256 signatures and exact `amountInPaise`, idempotently marking `Payment` as `captured` and `Booking` as `confirmed`/`paid`.
4. `PUT /api/bookings/:id/cancel` executes conditional status transition guards so repeated or concurrent cancellation requests cannot double-restore room inventory.

## 4. Frontend Architecture

- **React 19 + Vite (`frontend/src/`)**: Lazy-loaded route bundles via `React.lazy` + `Suspense`, chunked vendor splitting (`vendor-react`, `vendor-query`, `vendor-leaflet`, `vendor-socket`, `vendor-motion`) configured in [vite.config.js](../frontend/vite.config.js).
- **State Management**:
  - **Context API**: `AuthContext` (access token in memory, refresh bootstrap, Socket.IO real-time notification listener) and `ThemeContext` (light/dark persistence).
  - **TanStack Query (`@tanstack/react-query`)**: Server-state caching, debounced URL-synced search queries, mutations, and cache invalidation across student, owner, and admin dashboards.
- **Geospatial Discovery**: Lazy-loaded interactive Leaflet + OpenStreetMap map (`HostelMap.jsx`) synced with `/api/hostels` and `/api/hostels/nearby`.

