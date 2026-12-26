# HostelHub Database Design

HostelHub uses **MongoDB** with **Mongoose ODM** across 12 collections designed for relational integrity, geospatial discovery, session security, and immutable audit trails.

## 1. Entity-Relationship Diagram

```mermaid
erDiagram
  USER ||--o{ HOSTEL : "owns"
  USER ||--o{ REFRESH_SESSION : "holds"
  USER ||--o{ BOOKING : "books"
  USER ||--o{ REVIEW : "writes"
  USER ||--o{ FAVORITE : "saves"
  USER ||--o{ NOTIFICATION : "receives"
  USER ||--o{ SAVED_SEARCH : "creates"
  USER ||--o{ ADMIN_AUDIT_LOG : "performs"

  HOSTEL ||--o{ BOOKING : "receives"
  HOSTEL ||--o{ REVIEW : "has"
  HOSTEL ||--o{ FAVORITE : "bookmarked_in"
  HOSTEL ||--o{ PAYMENT : "earns"

  BOOKING ||--o{ PAYMENT : "paid_by"
  BOOKING ||--o{ BOOKING_AUDIT : "logs"
  PAYMENT ||--o{ PAYMENT_AUDIT : "logs"
  BOOKING ||--o| REVIEW : "verifies_stay"

  USER {
    ObjectId _id PK
    string name
    string email UK
    string password
    string role
    string ownerStatus
    boolean isActive
    boolean isEmailVerified
    number tokenVersion
    number failedLoginAttempts
    date lockUntil
  }

  REFRESH_SESSION {
    ObjectId _id PK
    ObjectId user FK
    string tokenHash UK
    string familyId
    date expiresAt
    date revokedAt
    string replacedByHash
  }

  HOSTEL {
    ObjectId _id PK
    string name
    string slug UK
    string type
    ObjectId owner FK
    object address
    GeoJSON location
    number startingPrice
    number highestPrice
    array roomTypes
    array amenities
    string status
    boolean verified
    number averageRating
    number totalReviews
  }

  BOOKING {
    ObjectId _id PK
    string bookingReference UK
    ObjectId user FK
    ObjectId hostel FK
    string roomType
    date checkIn
    date checkOut
    number guests
    number totalPrice
    string status
    string paymentStatus
    ObjectId latestPayment FK
    string idempotencyKey
  }

  PAYMENT {
    ObjectId _id PK
    string paymentReference UK
    ObjectId booking FK
    ObjectId user FK
    ObjectId hostel FK
    string provider
    boolean isSimulated
    number amount
    number amountInPaise
    string providerOrderId UK
    string providerPaymentId
    boolean signatureVerified
    string status
  }

  REVIEW {
    ObjectId _id PK
    ObjectId user FK
    ObjectId hostel FK
    ObjectId booking FK
    number rating
    string title
    string comment
    boolean isVerifiedStay
    object ownerReply
  }

  FAVORITE {
    ObjectId _id PK
    ObjectId user FK
    ObjectId hostel FK
  }

  NOTIFICATION {
    ObjectId _id PK
    ObjectId user FK
    string type
    string title
    string message
    boolean read
  }

  SAVED_SEARCH {
    ObjectId _id PK
    ObjectId user FK
    string name
    object filters
  }

  BOOKING_AUDIT {
    ObjectId _id PK
    ObjectId booking FK
    ObjectId actor FK
    string action
    string previousStatus
    string newStatus
  }

  PAYMENT_AUDIT {
    ObjectId _id PK
    ObjectId payment FK
    ObjectId booking FK
    string action
    string provider
    boolean isSimulated
  }

  ADMIN_AUDIT_LOG {
    ObjectId _id PK
    ObjectId admin FK
    string action
    string targetType
    ObjectId targetId
    string summary
  }
```

## 2. Key Indexes

- **Users**: Unique index on `email`; `tokenVersion` checked on every JWT request for instant global session revocation.
- **RefreshSessions**: Unique `tokenHash`, index on `familyId`, TTL index `{ expiresAt: 1 }` (`expireAfterSeconds: 0`), compound index `{ user: 1, revokedAt: 1 }`.
- **Hostels**: Unique `slug`, geospatial `2dsphere` index on `location` (GeoJSON `Point`), plus compound indexes for `status`, `address.city`, `startingPrice`, `averageRating`, and `createdAt`.
- **Bookings**: Unique `bookingReference`, indexes supporting active booking overlap detection (`user`, `hostel`, `status`, `checkIn`, `checkOut`) and idempotency keys.
- **Payments**: Unique `paymentReference` and `providerOrderId`, plus booking/user lookup indexes.
- **Reviews & Favorites**: Compound unique indexes `{ user: 1, hostel: 1 }` prevent duplicate reviews or duplicate wishlists per user/property.
- **Notifications & SavedSearches**: Compound index `{ user: 1, read: 1, createdAt: -1 }` on notifications and `{ user: 1, createdAt: -1 }` on saved searches.

## 3. Transactions & Replica Set Requirement

- Multi-document ACID transactions (`mongoose.startSession()` + `session.withTransaction()`) require a **MongoDB Replica Set** (standard on MongoDB Atlas or a local/Docker `rs0` replica set).
- When running against standalone MongoDB (`docker-compose.yml` default or standalone `mongodb-memory-server`), [transaction.js](../backend/utils/transaction.js) detects standalone topology and cleanly falls back to atomic conditional `findOneAndUpdate` inventory guards (`roomTypes.available: { $gte: 1 }`) with rollback compensation if downstream steps fail.

