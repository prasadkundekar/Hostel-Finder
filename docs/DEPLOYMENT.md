# HostelHub Deployment & Operations Guide

## 1. Containerized Deployment (Docker Compose)

Docker Compose provisions MongoDB 8.0, the Express API container (`node:22-alpine`), and the Nginx frontend container serving the built Vite SPA while reverse-proxying `/api/`, `/uploads/`, and `/socket.io/`.

### Start the Full Stack

```bash
# Build images and start mongodb, backend, and frontend
docker compose up -d --build

# Seed sample hostels and demo users on initial empty database
docker compose exec backend npm run seed
```

Services:
- **Frontend UI (Nginx)**: `http://localhost:5173`
- **Backend Health / Readiness**: `http://localhost:5000/api/health` and `http://localhost:5000/api/ready`
- **OpenAPI / Swagger UI**: `http://localhost:5000/api/docs` (raw JSON at `http://localhost:5000/api/docs.json`)

> **Important for Production**: Set `NODE_ENV=production` and pass strong 32+ character `JWT_SECRET` and distinct `REFRESH_TOKEN_SECRET` values via your host environment or secret manager. In production mode, [env.js](../backend/config/env.js) rejects weak/placeholder secrets, disables `ALLOW_IN_MEMORY_DB`, and disables `ALLOW_PAYMENT_SIMULATION`.

## 2. Environment Variables

All required and optional variable names are listed in [`.env.example`](../.env.example).

| Variable | Required in Prod | Purpose |
|---|---|---|
| `NODE_ENV` | Yes (`production`) | Enables strict secret/DB/CORS/cookie/payment checks |
| `PORT` | No (default `5000`) | HTTP listen port |
| `MONGODB_URI` | Yes | MongoDB connection string (Atlas or Replica Set recommended) |
| `JWT_SECRET` | Yes (32+ chars) | Access token HMAC secret |
| `REFRESH_TOKEN_SECRET` | Yes (32+ chars) | Distinct refresh cookie signing/secret |
| `ACCESS_TOKEN_EXPIRE` | No (default `15m`) | Short-lived JWT TTL |
| `REFRESH_TOKEN_EXPIRE_DAYS` | No (default `7`) | Refresh session lifetime in days |
| `CORS_ORIGINS` | Yes | Comma-separated allowed origins (no `*` with credentials) |
| `CLIENT_URL` | Yes | Frontend base URL used in reset/verification email links |
| `COOKIE_SAMESITE` | Recommended | `lax` for same-site proxy, `none` for cross-site HTTPS |
| `ALLOW_IN_MEMORY_DB` | No (`false` in prod) | Enables `mongodb-memory-server` fallback in dev/test |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` | Optional | Transactional SMTP email delivery (falls back to `jsonTransport` if unset) |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Optional | Real Razorpay checkout & HMAC webhook verification |
| `ALLOW_PAYMENT_SIMULATION` | No (`false` in prod) | Dev-only payment simulation when Razorpay keys are omitted |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` | Optional | Managed image storage (falls back to `/app/uploads` volume locally) |

## 3. Production Hardening Checklist

1. **MongoDB Replica Set**: Use MongoDB Atlas or a replica set (`rs0`) so `withTransaction()` executes multi-document ACID transactions across `Hostel`, `Booking`, `BookingAudit`, `Payment`, and `Notification`.
2. **HTTPS & Cookies**: Terminate TLS at Nginx/Cloudflare/Load Balancer. Set `COOKIE_SAMESITE=none` only if frontend and backend sit on different sites over HTTPS; otherwise keep the Nginx reverse-proxy topology and `COOKIE_SAMESITE=lax`.
3. **Razorpay Webhooks**: Configure Razorpay webhooks to `POST https://<your-domain>/api/payments/webhook` using `RAZORPAY_WEBHOOK_SECRET` (raw body signature verified in `app.js` + `paymentController.js`).
4. **Media Persistence**: Configure Cloudinary credentials in multi-instance or ephemeral deployments; otherwise mount persistent storage to `/app/uploads`.
5. **Graceful Shutdown & Probes**: Configure container orchestrator readiness probe on `GET /api/ready` (`200` when MongoDB `readyState === 1`, `503` otherwise) and liveness probe on `GET /api/health`.

## 4. Known Limitations

- **Single-Node Cache**: `backend/utils/cache.js` uses an in-process `Map` TTL cache for featured/trending/recommendation responses. If horizontally scaling multiple backend containers, replace it with Redis so cache invalidation stays consistent across instances.
- **Standalone MongoDB in Default Compose**: `docker-compose.yml` launches single-node `mongo:8.0` for zero-setup startup, which triggers the atomic conditional inventory update fallback rather than full replica-set multi-document transactions.
- **SMTP Sandbox / Resend Testing Domain**: Without a verified custom domain in Resend (or production SMTP credentials), transactional email falls back to `jsonTransport` or provider sandbox recipient restrictions.

