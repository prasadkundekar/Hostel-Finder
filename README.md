# HostelHub — Student Accommodation Discovery & Management Platform

HostelHub is a full-stack student housing marketplace built with the MERN stack, designed with production security controls, concurrency-safe room inventory booking, Razorpay payment verification, owner operations analytics, admin governance, real-time Socket.IO notifications, OpenAPI documentation, automated test suites, Docker Compose, and GitHub Actions CI.

## Core Capabilities

- **Advanced Authentication & Security**: Short-lived JWT access tokens, HttpOnly rotating refresh cookies with reuse detection and family revocation, double-submit CSRF protection (`X-CSRF-Token`), brute-force lockout protection, single-use hashed password reset and email verification tokens, Helmet, strict CORS, request IDs, and rate limiting.
- **Hostel Discovery & Maps**: Multi-criteria filtering (city, locality, price range, room/hostel type, amenities, rating, availability), sorting (`price_asc`, `price_desc`, `rating`, `popular`, `newest`), server pagination, MongoDB `2dsphere` geospatial `/nearby` search, interactive Leaflet maps, property comparison, and rule-based recommendations.
- **Concurrency-Safe Booking Engine**: Server-side price calculation, date/capacity validation, overlapping reservation checks, atomic room inventory decrement/restoration (MongoDB transactions when replica set is available, with conditional atomic fallback), booking state machine, and audit trails (`BookingAudit`).
- **Payment Integration**: Provider abstraction supporting Razorpay orders, HMAC-SHA256 payment & raw-body webhook signature verification, idempotent payment capture, refunds, `PaymentAudit` records, and clearly labelled dev-only simulation.
- **Owner Property Console**: Verification application workflow (`none -> pending -> approved`), property CRUD with field whitelisting, room inventory updates, Cloudinary/local image upload & deletion, booking status updates, review replies, and revenue/occupancy analytics.
- **Admin Governance Console**: Strict admin RBAC for owner application approval, user suspension/reactivation, listing/review moderation, platform revenue & user growth aggregation analytics, activity feed, and `AdminAuditLog` records.
- **Real-Time Notifications & Discovery Personalization**: Socket.IO user-scoped alerts, saved searches, recently viewed properties, wishlists, and verified-stay reviews.

## Tech Stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, Vite, Tailwind CSS 4, TanStack Query, React Router 7, Axios, Framer Motion, Leaflet / React Leaflet, Socket.IO Client, React Hot Toast |
| Backend | Node.js 22, Express 4, MongoDB 8 / Mongoose, JWT, bcryptjs, express-validator, Multer, Nodemailer, Helmet, Swagger UI (`openapi.js`) |
| Testing & CI | Vitest, Supertest, React Testing Library, Playwright (E2E), ESLint, GitHub Actions |
| Containers | Docker multi-stage builds, Nginx reverse proxy, Docker Compose |

## Documentation & Diagrams

- **[System Architecture & Sequence Flows](docs/ARCHITECTURE.md)** (Mermaid diagrams + layering)
- **[Database Design & ER Diagram](docs/DATABASE_DESIGN.md)** (All 12 collections, indexes, and transaction notes)
- **[Deployment & Operations Guide](docs/DEPLOYMENT.md)** (Docker Compose, environment variables, production checklist, known limitations)
- **Live Interactive API Docs (OpenAPI 3.0.3)**: `http://localhost:5000/api/docs` (spec JSON: `/api/docs.json`)

## Local Development Setup

### Prerequisites
- Node.js 20+ (CI uses Node 22)
- MongoDB 7/8 (optional locally when `ALLOW_IN_MEMORY_DB=true` is set in `backend/.env`)

### 1. Environment Configuration
Copy `.env.example` to `backend/.env` and customize secrets/credentials (never commit `.env`):

```bash
cp .env.example backend/.env
```

### 2. Install & Run Backend
```bash
cd backend
npm install
npm run seed   # Optional when using external MongoDB; in-memory mode auto-seeds
npm run dev    # Starts API on http://localhost:5000
```

### 3. Install & Run Frontend
```bash
cd frontend
npm install
npm run dev    # Starts Vite dev server on http://localhost:5173 (proxies /api to :5000)
```

### Demo Seed Accounts
| Role | Email | Password |
|---|---|---|
| Admin | `admin@hostelfinder.com` | `admin123` |
| Approved Owner | `amit@test.com` | `test123` |
| Student | `rahul@test.com` | `test123` |

## Docker Compose Quick Start

```bash
docker compose up -d --build
docker compose exec backend npm run seed
```

Open `http://localhost:5173` (Nginx serves the SPA and proxies `/api`, `/uploads`, and `/socket.io` to the backend container).

## Testing Instructions

All test suites run against isolated test data (`ALLOW_IN_MEMORY_DB=true` for automated backend & E2E runs; mocked API layer for RTL component specs) and never touch production databases.

### Backend API & Concurrency Tests (Vitest + Supertest)
```bash
cd backend
npm test
```
Covers 9 test suites (`33`+ tests): authentication/CSRF/token reuse, discovery/geospatial search, booking concurrency/cancellations, Razorpay signatures/webhooks, owner scoping, admin RBAC/analytics, Socket.IO/saved searches/verified reviews/recommendations, notifications IDOR/favorites/OpenAPI docs, and email transport diagnostics.

### Frontend Lint, Component Tests & Build
```bash
cd frontend
npm run lint
npm test       # Vitest + React Testing Library
npm run build  # Production bundle verification
```

### End-to-End Tests (Playwright)
Starts an isolated backend (`127.0.0.1:5055` with in-memory MongoDB & dev payment simulation) and Vite server (`localhost:4173`):

```bash
cd frontend
npx playwright install chromium   # Required once on Linux/macOS (Windows can use Edge)
npm run test:e2e
```

Covers 11 end-to-end journeys: student signup, login, search, hostel details, favorites, booking + payment simulation, booking history, cancellation, owner property creation & inventory management, and admin listing approval.

## Known Limitations

- Caching uses an in-process TTL `Map` (`backend/utils/cache.js`); multi-instance horizontal scaling should swap in Redis.
- Multi-document MongoDB transactions require a replica set (`rs0` or Atlas); standalone MongoDB instances automatically use the conditional atomic inventory update fallback.
- Real Razorpay checkout, Cloudinary image uploads, and external SMTP delivery fall back gracefully to development simulation / local `/uploads` / `jsonTransport` unless provider credentials are supplied.
