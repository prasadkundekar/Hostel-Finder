const jsonContent = (schema) => ({
  'application/json': { schema },
});

const ref = (name) => ({ $ref: `#/components/schemas/${name}` });

const okResponse = (description, dataSchema) => ({
  description,
  content: jsonContent({
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      message: { type: 'string' },
      data: dataSchema || { type: 'object' },
      requestId: { type: 'string', format: 'uuid' },
    },
  }),
});

const errorRef = (description) => ({
  description,
  content: jsonContent(ref('ApiError')),
});

const idParam = (name = 'id', description = 'MongoDB ObjectId') => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'string', pattern: '^[a-fA-F0-9]{24}$' },
});

const openApiSpec = {
  openapi: '3.0.3',
  info: {
    title: 'HostelHub API',
    version: '1.0.0',
    description:
      'REST API for HostelHub — a student accommodation discovery, booking, payment, owner operations, and admin governance platform.',
    license: { name: 'MIT' },
  },
  servers: [
    { url: 'http://localhost:5000', description: 'Local Development Server' },
    { url: '/', description: 'Same-origin deployment / reverse proxy' },
  ],
  tags: [
    { name: 'Health', description: 'Liveness and database readiness probes' },
    { name: 'Auth', description: 'Registration, login, refresh token rotation, CSRF, password reset, email verification' },
    { name: 'Hostels', description: 'Discovery, filtering, geospatial search, recommendations, and property CRUD' },
    { name: 'Bookings', description: 'Concurrency-safe booking creation, server pricing, cancellation, and history' },
    { name: 'Payments', description: 'Razorpay order/signature/webhook verification, refunds, and dev simulation' },
    { name: 'Reviews', description: 'Verified-stay reviews and ratings' },
    { name: 'Favorites', description: 'Saved wishlist properties' },
    { name: 'Users', description: 'Profile, owner application workflow, saved searches, recently viewed, admin user list' },
    { name: 'Notifications', description: 'User-scoped notifications and Socket.IO alerts' },
    { name: 'Owner', description: 'Approved-owner property management, inventory, uploads, bookings, and analytics' },
    { name: 'Admin', description: 'Admin moderation, platform analytics, activity monitoring, and audit logs' },
  ],
  components: {
    securitySchemes: {
      BearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Short-lived JWT access token returned by login/signup/refresh',
      },
      CsrfTokenHeader: {
        type: 'apiKey',
        in: 'header',
        name: 'X-CSRF-Token',
        description: 'Double-submit CSRF token obtained from GET /api/auth/csrf-token or hh_csrf cookie',
      },
    },
    schemas: {
      ApiError: {
        type: 'object',
        properties: {
          success: { type: 'boolean', example: false },
          message: { type: 'string', example: 'Validation failed' },
          errors: { type: 'array', items: { type: 'object' } },
          requestId: { type: 'string', format: 'uuid' },
        },
      },
      UserSummary: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          name: { type: 'string' },
          email: { type: 'string', format: 'email' },
          role: { type: 'string', enum: ['student', 'owner', 'admin'] },
          ownerStatus: { type: 'string', enum: ['none', 'pending', 'approved', 'rejected'] },
          isActive: { type: 'boolean' },
          isEmailVerified: { type: 'boolean' },
        },
      },
      RoomType: {
        type: 'object',
        required: ['type', 'price', 'capacity', 'available'],
        properties: {
          type: { type: 'string', enum: ['single', 'double', 'triple', 'dormitory'] },
          price: { type: 'number', minimum: 0 },
          capacity: { type: 'integer', minimum: 1 },
          available: { type: 'integer', minimum: 0 },
        },
      },
      Hostel: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          name: { type: 'string' },
          slug: { type: 'string' },
          description: { type: 'string' },
          type: { type: 'string', enum: ['boys', 'girls', 'coed'] },
          startingPrice: { type: 'number' },
          highestPrice: { type: 'number' },
          averageRating: { type: 'number' },
          totalReviews: { type: 'integer' },
          status: { type: 'string', enum: ['pending', 'active', 'inactive', 'rejected'] },
          verified: { type: 'boolean' },
          amenities: { type: 'array', items: { type: 'string' } },
          roomTypes: { type: 'array', items: ref('RoomType') },
          address: {
            type: 'object',
            properties: {
              street: { type: 'string' },
              city: { type: 'string' },
              state: { type: 'string' },
              pincode: { type: 'string' },
              coordinates: {
                type: 'object',
                properties: { lat: { type: 'number' }, lng: { type: 'number' } },
              },
            },
          },
        },
      },
      Booking: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          bookingReference: { type: 'string', example: 'HH-20261226-A1B2C3' },
          user: { type: 'string' },
          hostel: { oneOf: [{ type: 'string' }, ref('Hostel')] },
          roomType: { type: 'string', enum: ['single', 'double', 'triple', 'dormitory'] },
          checkIn: { type: 'string', format: 'date-time' },
          checkOut: { type: 'string', format: 'date-time' },
          guests: { type: 'integer', minimum: 1 },
          totalPrice: { type: 'number' },
          status: { type: 'string', enum: ['pending', 'confirmed', 'cancelled', 'completed'] },
          paymentStatus: { type: 'string', enum: ['pending', 'paid', 'refunded', 'failed'] },
        },
      },
      Payment: {
        type: 'object',
        properties: {
          _id: { type: 'string' },
          paymentReference: { type: 'string', example: 'PAY-20261226-9F8E7D' },
          booking: { type: 'string' },
          provider: { type: 'string', enum: ['razorpay', 'dev_simulation'] },
          isSimulated: { type: 'boolean' },
          amount: { type: 'number' },
          amountInPaise: { type: 'integer' },
          currency: { type: 'string', enum: ['INR'] },
          status: { type: 'string', enum: ['created', 'authorized', 'captured', 'failed', 'refunded'] },
          providerOrderId: { type: 'string' },
        },
      },
    },
  },
  paths: {
    '/api/health': {
      get: {
        tags: ['Health'],
        summary: 'API liveness probe',
        responses: { 200: okResponse('API process is running') },
      },
    },
    '/api/ready': {
      get: {
        tags: ['Health'],
        summary: 'API & MongoDB readiness probe',
        responses: {
          200: okResponse('MongoDB connection ready'),
          503: errorRef('MongoDB not connected'),
        },
      },
    },
    '/api/auth/csrf-token': {
      get: {
        tags: ['Auth'],
        summary: 'Issue CSRF double-submit token cookie and header token',
        responses: { 200: okResponse('CSRF token issued') },
      },
    },
    '/api/auth/signup': {
      post: {
        tags: ['Auth'],
        summary: 'Register student or submit owner application (admin registration blocked)',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['name', 'email', 'password'],
            properties: {
              name: { type: 'string' },
              email: { type: 'string', format: 'email' },
              password: { type: 'string', minLength: 8 },
              phone: { type: 'string' },
              role: { type: 'string', enum: ['student', 'owner'] },
              businessName: { type: 'string' },
            },
          }),
        },
        responses: {
          201: okResponse('Account created', ref('UserSummary')),
          400: errorRef('Validation failed'),
          403: errorRef('Forbidden privilege escalation'),
        },
      },
    },
    '/api/auth/login': {
      post: {
        tags: ['Auth'],
        summary: 'Authenticate user and issue access token + HttpOnly refresh cookie',
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['email', 'password'],
            properties: {
              email: { type: 'string', format: 'email' },
              password: { type: 'string' },
            },
          }),
        },
        responses: {
          200: okResponse('Authenticated'),
          401: errorRef('Invalid credentials'),
          423: errorRef('Account temporarily locked after failed login attempts'),
        },
      },
    },
    '/api/auth/refresh': {
      post: {
        tags: ['Auth'],
        summary: 'Rotate refresh token and issue fresh access token (with reuse detection)',
        security: [{ CsrfTokenHeader: [] }],
        responses: { 200: okResponse('Session refreshed'), 401: errorRef('Invalid or reused token') },
      },
    },
    '/api/auth/logout': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke current refresh session',
        security: [{ CsrfTokenHeader: [] }],
        responses: { 200: okResponse('Logged out') },
      },
    },
    '/api/auth/logout-all': {
      post: {
        tags: ['Auth'],
        summary: 'Revoke all refresh sessions and increment tokenVersion',
        security: [{ BearerAuth: [], CsrfTokenHeader: [] }],
        responses: { 200: okResponse('Logged out from all devices') },
      },
    },
    '/api/auth/me': {
      get: {
        tags: ['Auth'],
        summary: 'Get authenticated user profile',
        security: [{ BearerAuth: [] }],
        responses: { 200: okResponse('User profile', ref('UserSummary')) },
      },
    },
    '/api/auth/forgot-password': {
      post: {
        tags: ['Auth'],
        summary: 'Request time-limited password reset token',
        requestBody: {
          required: true,
          content: jsonContent({ type: 'object', required: ['email'], properties: { email: { type: 'string' } } }),
        },
        responses: { 200: okResponse('Generic reset acknowledgment') },
      },
    },
    '/api/auth/reset-password': {
      post: {
        tags: ['Auth'],
        summary: 'Reset password using single-use reset token',
        responses: { 200: okResponse('Password reset'), 400: errorRef('Invalid or expired token') },
      },
    },
    '/api/auth/verify-email': {
      post: {
        tags: ['Auth'],
        summary: 'Verify user email address using single-use token',
        responses: { 200: okResponse('Email verified'), 400: errorRef('Invalid or expired token') },
      },
    },
    '/api/auth/resend-verification': {
      post: {
        tags: ['Auth'],
        summary: 'Resend email verification link (rate-limited)',
        responses: { 200: okResponse('Verification sent if applicable') },
      },
    },
    '/api/auth/change-password': {
      put: {
        tags: ['Auth'],
        summary: 'Change password and revoke existing sessions',
        security: [{ BearerAuth: [] }],
        responses: { 200: okResponse('Password updated') },
      },
    },
    '/api/hostels': {
      get: {
        tags: ['Hostels'],
        summary: 'Discover hostels with validated filters, sorting, and pagination',
        parameters: [
          { name: 'search', in: 'query', schema: { type: 'string' } },
          { name: 'city', in: 'query', schema: { type: 'string' } },
          { name: 'locality', in: 'query', schema: { type: 'string' } },
          { name: 'type', in: 'query', schema: { type: 'string', enum: ['boys', 'girls', 'coed'] } },
          { name: 'roomType', in: 'query', schema: { type: 'string', enum: ['single', 'double', 'triple', 'dormitory'] } },
          { name: 'minPrice', in: 'query', schema: { type: 'number' } },
          { name: 'maxPrice', in: 'query', schema: { type: 'number' } },
          { name: 'amenities', in: 'query', schema: { type: 'string' } },
          { name: 'rating', in: 'query', schema: { type: 'number' } },
          { name: 'available', in: 'query', schema: { type: 'boolean' } },
          { name: 'sort', in: 'query', schema: { type: 'string', enum: ['price_asc', 'price_desc', 'rating', 'popular', 'newest'] } },
          { name: 'page', in: 'query', schema: { type: 'integer', minimum: 1 } },
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50 } },
        ],
        responses: { 200: okResponse('Paginated hostel list', { type: 'array', items: ref('Hostel') }) },
      },
      post: {
        tags: ['Hostels'],
        summary: 'Create hostel listing (approved owner/admin)',
        security: [{ BearerAuth: [] }],
        responses: { 201: okResponse('Hostel created', ref('Hostel')), 403: errorRef('Approved owner required') },
      },
    },
    '/api/hostels/nearby': {
      get: {
        tags: ['Hostels'],
        summary: 'Geospatial nearby hostel discovery via MongoDB 2dsphere index',
        parameters: [
          { name: 'lat', in: 'query', required: true, schema: { type: 'number' } },
          { name: 'lng', in: 'query', required: true, schema: { type: 'number' } },
          { name: 'radiusKm', in: 'query', schema: { type: 'number', default: 10 } },
        ],
        responses: { 200: okResponse('Nearby hostels ordered by distance') },
      },
    },
    '/api/hostels/recommendations': {
      get: {
        tags: ['Hostels'],
        summary: 'Rule-based hostel recommendations scored by budget, location, amenities, rating, availability',
        responses: { 200: okResponse('Recommended hostels with transparent score breakdown') },
      },
    },
    '/api/hostels/featured': {
      get: { tags: ['Hostels'], summary: 'Featured verified hostels', responses: { 200: okResponse('Featured hostels') } },
    },
    '/api/hostels/trending': {
      get: { tags: ['Hostels'], summary: 'Trending hostels by views/rating', responses: { 200: okResponse('Trending hostels') } },
    },
    '/api/hostels/{id}': {
      get: {
        tags: ['Hostels'],
        summary: 'Get single hostel details by ID',
        parameters: [idParam()],
        responses: { 200: okResponse('Hostel details', ref('Hostel')), 404: errorRef('Hostel not found') },
      },
      put: {
        tags: ['Hostels'],
        summary: 'Update owned hostel with field whitelist',
        security: [{ BearerAuth: [] }],
        parameters: [idParam()],
        responses: { 200: okResponse('Hostel updated'), 403: errorRef('Ownership required') },
      },
      delete: {
        tags: ['Hostels'],
        summary: 'Delete owned hostel',
        security: [{ BearerAuth: [] }],
        parameters: [idParam()],
        responses: { 200: okResponse('Hostel deleted'), 403: errorRef('Ownership required') },
      },
    },
    '/api/hostels/admin/all': {
      get: { tags: ['Hostels'], summary: 'Admin list of all hostels', security: [{ BearerAuth: [] }], responses: { 200: okResponse('All hostels') } },
    },
    '/api/hostels/admin/{id}/status': {
      put: { tags: ['Hostels'], summary: 'Update hostel moderation status (Admin)', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Status updated') } },
    },
    '/api/bookings': {
      post: {
        tags: ['Bookings'],
        summary: 'Create booking with atomic inventory reservation and server-side price calculation',
        security: [{ BearerAuth: [] }],
        requestBody: {
          required: true,
          content: jsonContent({
            type: 'object',
            required: ['hostelId', 'roomType', 'checkIn', 'checkOut'],
            properties: {
              hostelId: { type: 'string' },
              roomType: { type: 'string', enum: ['single', 'double', 'triple', 'dormitory'] },
              checkIn: { type: 'string', format: 'date' },
              checkOut: { type: 'string', format: 'date' },
              guests: { type: 'integer', minimum: 1 },
              specialRequests: { type: 'string' },
            },
          }),
        },
        responses: { 201: okResponse('Booking reserved', ref('Booking')), 400: errorRef('Validation/availability failure') },
      },
      get: {
        tags: ['Bookings'],
        summary: 'List all platform bookings (Admin)',
        security: [{ BearerAuth: [] }],
        responses: { 200: okResponse('All bookings') },
      },
    },
    '/api/bookings/my': {
      get: { tags: ['Bookings'], summary: 'Current user booking history', security: [{ BearerAuth: [] }], responses: { 200: okResponse('User bookings') } },
    },
    '/api/bookings/stats': {
      get: { tags: ['Bookings'], summary: 'Admin booking statistics', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Booking stats') } },
    },
    '/api/bookings/{id}': {
      get: { tags: ['Bookings'], summary: 'Get booking details (owner/student/admin)', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Booking', ref('Booking')) } },
    },
    '/api/bookings/{id}/cancel': {
      put: {
        tags: ['Bookings'],
        summary: 'Cancel booking with idempotent inventory restoration and refund workflow',
        security: [{ BearerAuth: [] }],
        parameters: [idParam()],
        responses: { 200: okResponse('Booking cancelled'), 400: errorRef('Invalid transition') },
      },
    },
    '/api/bookings/{id}/status': {
      patch: {
        tags: ['Bookings'],
        summary: 'Transition booking status (Owner/Admin)',
        security: [{ BearerAuth: [] }],
        parameters: [idParam()],
        responses: { 200: okResponse('Booking status updated') },
      },
    },
    '/api/payments/orders': {
      post: { tags: ['Payments'], summary: 'Create backend Razorpay or dev-simulation order', security: [{ BearerAuth: [] }], responses: { 201: okResponse('Payment order created', ref('Payment')) } },
    },
    '/api/payments/verify': {
      post: { tags: ['Payments'], summary: 'Verify Razorpay HMAC signature and capture payment idempotently', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Payment verified') } },
    },
    '/api/payments/fail': {
      post: { tags: ['Payments'], summary: 'Record failed payment attempt', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Payment marked failed') } },
    },
    '/api/payments/dev-simulate': {
      post: { tags: ['Payments'], summary: 'Explicit development-only simulated payment completion', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Simulated payment captured'), 403: errorRef('Disabled in production') } },
    },
    '/api/payments/webhook': {
      post: { tags: ['Payments'], summary: 'Razorpay server-to-server webhook verified via HMAC-SHA256 raw body signature', responses: { 200: okResponse('Webhook processed'), 400: errorRef('Invalid webhook signature') } },
    },
    '/api/payments/my': {
      get: { tags: ['Payments'], summary: 'Current user payment records', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Payment list') } },
    },
    '/api/payments/booking/{bookingId}': {
      get: { tags: ['Payments'], summary: 'Payment history for a booking', security: [{ BearerAuth: [] }], parameters: [idParam('bookingId')], responses: { 200: okResponse('Booking payments') } },
    },
    '/api/payments/booking/{bookingId}/refund': {
      post: { tags: ['Payments'], summary: 'Trigger refund for a paid booking (Owner/Admin)', security: [{ BearerAuth: [] }], parameters: [idParam('bookingId')], responses: { 200: okResponse('Refund recorded') } },
    },
    '/api/reviews/{hostelId}': {
      get: { tags: ['Reviews'], summary: 'Get reviews for a hostel', parameters: [idParam('hostelId')], responses: { 200: okResponse('Hostel reviews') } },
      post: { tags: ['Reviews'], summary: 'Create verified-stay review', security: [{ BearerAuth: [] }], parameters: [idParam('hostelId')], responses: { 201: okResponse('Review created'), 403: errorRef('Eligible completed stay required') } },
    },
    '/api/reviews/{id}': {
      put: { tags: ['Reviews'], summary: 'Update own review', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Review updated') } },
      delete: { tags: ['Reviews'], summary: 'Delete own review or admin moderation', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Review deleted') } },
    },
    '/api/favorites': {
      get: { tags: ['Favorites'], summary: 'Get saved favorites', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Favorites') } },
    },
    '/api/favorites/{hostelId}': {
      post: { tags: ['Favorites'], summary: 'Toggle hostel favorite', security: [{ BearerAuth: [] }], parameters: [idParam('hostelId')], responses: { 200: okResponse('Favorite toggled') } },
      delete: { tags: ['Favorites'], summary: 'Remove favorite', security: [{ BearerAuth: [] }], parameters: [idParam('hostelId')], responses: { 200: okResponse('Favorite removed') } },
    },
    '/api/favorites/check/{hostelId}': {
      get: { tags: ['Favorites'], summary: 'Check favorite status', security: [{ BearerAuth: [] }], parameters: [idParam('hostelId')], responses: { 200: okResponse('Favorite boolean') } },
    },
    '/api/users/profile': {
      put: { tags: ['Users'], summary: 'Update own user profile', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Profile updated') } },
      delete: { tags: ['Users'], summary: 'Delete own user account', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Account deleted') } },
    },
    '/api/users/apply-owner': {
      post: { tags: ['Users'], summary: 'Submit owner verification application', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Application submitted') } },
    },
    '/api/users/recently-viewed': {
      get: { tags: ['Users'], summary: 'Get recently viewed hostels', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Recently viewed') } },
      delete: { tags: ['Users'], summary: 'Clear recently viewed hostels', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Cleared') } },
    },
    '/api/users/recently-viewed/{hostelId}': {
      post: { tags: ['Users'], summary: 'Track hostel view', security: [{ BearerAuth: [] }], parameters: [idParam('hostelId')], responses: { 200: okResponse('Tracked') } },
    },
    '/api/users/saved-searches': {
      get: { tags: ['Users'], summary: 'Get saved search presets', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Saved searches') } },
      post: { tags: ['Users'], summary: 'Save a search filter preset', security: [{ BearerAuth: [] }], responses: { 201: okResponse('Saved search created') } },
    },
    '/api/users/saved-searches/{id}': {
      delete: { tags: ['Users'], summary: 'Delete saved search preset', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Saved search deleted') } },
    },
    '/api/users/owner-applications': {
      get: { tags: ['Users'], summary: 'List owner applications (Admin)', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Owner applications') } },
    },
    '/api/users/{id}/owner-status': {
      put: { tags: ['Users'], summary: 'Approve or reject owner application (Admin)', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Owner application reviewed') } },
    },
    '/api/users': {
      get: { tags: ['Users'], summary: 'List users (Admin)', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Users list') } },
    },
    '/api/users/{id}': {
      delete: { tags: ['Users'], summary: 'Delete user (Admin)', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('User deleted') } },
    },
    '/api/notifications': {
      get: { tags: ['Notifications'], summary: 'List own notifications', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Notifications') } },
      delete: { tags: ['Notifications'], summary: 'Clear own notifications', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Cleared') } },
    },
    '/api/notifications/read-all': {
      put: { tags: ['Notifications'], summary: 'Mark all notifications read', security: [{ BearerAuth: [] }], responses: { 200: okResponse('All marked read') } },
    },
    '/api/notifications/{id}/read': {
      put: { tags: ['Notifications'], summary: 'Mark single notification read (ownership enforced)', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Marked read'), 403: errorRef('Ownership check failed') } },
    },
    '/api/notifications/{id}': {
      delete: { tags: ['Notifications'], summary: 'Delete own notification', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Notification deleted'), 403: errorRef('Ownership check failed') } },
    },
    '/api/owner/analytics': {
      get: { tags: ['Owner'], summary: 'Owner occupancy, revenue, and property performance analytics', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Owner analytics') } },
    },
    '/api/owner/hostels': {
      get: { tags: ['Owner'], summary: 'List properties owned by authenticated owner', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Owned properties') } },
    },
    '/api/owner/hostels/{id}/availability': {
      patch: { tags: ['Owner'], summary: 'Update room inventory counts for owned property', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Availability updated') } },
    },
    '/api/owner/uploads': {
      post: { tags: ['Owner'], summary: 'Upload property images (Cloudinary or local disk)', security: [{ BearerAuth: [] }], responses: { 201: okResponse('Images uploaded') } },
      delete: { tags: ['Owner'], summary: 'Securely delete owned property image', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Image deleted') } },
    },
    '/api/owner/bookings': {
      get: { tags: ['Owner'], summary: 'List bookings scoped to owner properties', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Owner bookings') } },
    },
    '/api/owner/reviews': {
      get: { tags: ['Owner'], summary: 'List reviews scoped to owner properties', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Owner reviews') } },
    },
    '/api/owner/reviews/{reviewId}/reply': {
      post: { tags: ['Owner'], summary: 'Post owner reply to review on owned property', security: [{ BearerAuth: [] }], parameters: [idParam('reviewId')], responses: { 200: okResponse('Reply posted') } },
    },
    '/api/admin/analytics': {
      get: { tags: ['Admin'], summary: 'Platform revenue, booking, user growth, and inventory analytics', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Admin analytics') } },
    },
    '/api/admin/activity': {
      get: { tags: ['Admin'], summary: 'Recent platform activity stream', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Recent activity') } },
    },
    '/api/admin/audit-logs': {
      get: { tags: ['Admin'], summary: 'Paginated admin audit logs', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Audit logs') } },
    },
    '/api/admin/users/{id}/status': {
      patch: { tags: ['Admin'], summary: 'Suspend or reactivate user account', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('User status updated') } },
    },
    '/api/admin/hostels/{id}/moderate': {
      patch: { tags: ['Admin'], summary: 'Moderate hostel status/verified state with audit log', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Hostel moderated') } },
    },
    '/api/admin/reviews': {
      get: { tags: ['Admin'], summary: 'List reviews for moderation', security: [{ BearerAuth: [] }], responses: { 200: okResponse('Reviews') } },
    },
    '/api/admin/reviews/{id}': {
      delete: { tags: ['Admin'], summary: 'Remove moderated review and recalculate rating', security: [{ BearerAuth: [] }], parameters: [idParam()], responses: { 200: okResponse('Review removed') } },
    },
  },
};

export default openApiSpec;

