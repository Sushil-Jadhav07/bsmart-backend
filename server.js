// ─── GLOBAL ERROR HANDLERS ─────────────────────────────────────────────────
// MUST be at the very top — prevents Node from dying on unhandled errors
process.on('uncaughtException', (err) => {
  console.error('[FATAL] Uncaught Exception:', err.stack || err.message);
  // Do NOT call process.exit() — PM2 will restart if truly needed
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('[FATAL] Unhandled Rejection at:', promise, '\nReason:', reason);
  // Do NOT call process.exit() — keeps server alive through async failures
});
// ───────────────────────────────────────────────────────────────────────────

require('dotenv').config();
const express = require('express');
const cors = require('cors');
const http = require('http');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const { registerCallHandlers } = require('./src/sockets/callSignaling');
const { registerGroupCallHandlers } = require('./src/sockets/groupCallSignaling');
const path = require('path');
const connectDB = require('./src/config/db');
const User = require('./src/models/User');
const swaggerUi = require('swagger-ui-express');
const swaggerSpecs = require('./src/config/swagger');
const passport = require('./src/config/passport');

// Import routes
const authRoutes             = require('./src/routes/auth.routes');
const postRoutes             = require('./src/routes/post.routes');
const uploadRoutes           = require('./src/routes/upload.routes');
const userRoutes             = require('./src/routes/user.routes');
const commentRoutes          = require('./src/routes/comment.routes');
const viewRoutes             = require('./src/routes/view.routes');
const storyRoutes            = require('./src/routes/story.routes');
const followRoutes           = require('./src/routes/follow.routes');
const vendorRoutes           = require('./src/routes/vendor.routes');
const adminRoutes            = require('./src/routes/admin.routes');
const memberRoutes           = require('./src/routes/member.routes');
const adRoutes               = require('./src/routes/ad.routes');
const walletRoutes           = require('./src/routes/wallet.routes');
const notificationRoutes     = require('./src/routes/notification.routes');
const memberV1Routes         = require('./src/routes/member.v1.routes');
const vendorV1Routes         = require('./src/routes/vendor.v1.routes');
const salesRoutes            = require('./src/routes/sales.routes');
const countryRoutes          = require('./src/routes/country.routes');
const locationRoutes         = require('./src/routes/location.routes');
const vendorPackageRoutes    = require('./src/routes/vendorPackage.routes');
const emailRoutes            = require('./src/routes/email.routes');  // <- EMAIL
const reportRoutes           = require('./src/routes/report.routes');
const highlightRoutes        = require('./src/routes/highlight.routes');
const searchRoutes           = require('./src/routes/search.routes');
const suggestionRoutes       = require('./src/routes/suggestion.routes');
const contentReportRoutes    = require('./src/routes/contentReport.routes');
const chatRoutes             = require('./src/routes/chat.routes');
const notificationPrefRoutes  = require('./src/routes/notificationPreference.routes');
const tweetRoutes           = require('./src/routes/tweet.routes');
const promoteReelRoutes = require('./src/routes/promoteReel.routes');
const savedRoutes          = require('./src/routes/saved.routes');
const influencerProductRoutes = require('./src/routes/influencerProduct.routes');
const marketplaceCategoryRoutes = require('./src/routes/marketplaceCategory.routes');
const marketplaceTagRoutes = require('./src/routes/marketplaceTag.routes');
const marketplacePromoBannerRoutes = require('./src/routes/marketplacePromoBanner.routes');
const marketplaceHeroSlideRoutes = require('./src/routes/marketplaceHeroSlide.routes');
const influencerServiceRoutes = require('./src/routes/influencerService.routes');
const cartRoutes = require('./src/routes/cart.routes');
const orderRoutes = require('./src/routes/order.routes');
const serviceBookingRoutes = require('./src/routes/serviceBooking.routes');
const listingSubscriptionRoutes = require('./src/routes/listingSubscription.routes');
const webhookRoutes = require('./src/routes/webhook.routes');
const wishlistRoutes = require('./src/routes/wishlist.routes');
const callRoutes = require('./src/routes/call.routes');
const groupCallRoutes = require('./src/routes/groupCall.routes');
const addressRoutes = require('./src/routes/address.routes');
const pushTokenRoutes      = require('./src/routes/pushToken.routes');      // <- PUSH NOTIFICATIONS
const settingsRoutes       = require('./src/routes/settings.routes');       // <- ACCOUNT SETTINGS
const privacyRoutes        = require('./src/routes/privacy.routes');        // <- PRIVACY SETTINGS
const smsRoutes            = require('./src/routes/sms.routes');            // <- SMS OTP
const whatsappRoutes       = require('./src/routes/whatsapp.routes');       // <- WHATSAPP OTP
const supportQueryRoutes   = require('./src/routes/supportQuery.routes');   // <- SUPPORT QUERIES
const faqRoutes            = require('./src/routes/faq.routes');            // <- FAQ
const policyRoutes         = require('./src/routes/policy.routes');         // <- LEGAL POLICIES
const seedPolicies         = require('./src/seeds/policy.seed');            // <- LEGAL POLICIES SEED
const giftCardRoutes       = require('./src/routes/giftCard.routes');       // <- GIFT CARDS
const giftCardOrderRoutes  = require('./src/routes/giftCardOrder.routes');  // <- GIFT CARD ORDERS
const bugReportRoutes      = require('./src/routes/bugReport.routes');      // <- BUG REPORTS
const razorpayRoutes       = require('./src/routes/razorpay.routes');       // <- RAZORPAY DIRECT API

const app    = express();
const server = http.createServer(app);

app.set('trust proxy', true);

// ─── CORS SETUP ────────────────────────────────────────────────────────────
const corsOptions = {
  origin: function (origin, callback) {
    if (!origin) return callback(null, true);
    if (origin.includes('localhost') || origin.includes('127.0.0.1')) {
      return callback(null, true);
    }
    callback(null, true);
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Origin', 'Accept', 'Cache-Control', 'Pragma'],
};

app.use(cors(corsOptions));

// ─── REQUEST LOGGER ────────────────────────────────────────────────────────
app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});
// ──────────────────────────────────────────────────────────────────────────

// ─── SOCKET.IO SETUP ──────────────────────────────────────────────────────
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
  pingTimeout: 60000,      // how long to wait for pong before disconnecting
  pingInterval: 25000,     // how often to ping clients
  maxHttpBufferSize: 1e6,  // 1MB max socket message — prevents memory spikes
});

// userId → socketId mapping (in-memory)
const onlineUsers = new Map();

const emitOnlineUsersUpdate = async () => {
  const allIds = Array.from(onlineUsers.keys());
  try {
    const hidden = await User.find(
      { _id: { $in: allIds }, 'privacy.activity_status.show_online_status': false },
      { _id: 1 }
    ).lean();
    const hiddenSet = new Set(hidden.map((u) => String(u._id)));
    io.emit('online-users-updated', {
      onlineUserIds: allIds.filter((id) => !hiddenSet.has(id)),
    });
  } catch {
    // DB unavailable — fall back to unfiltered list rather than dropping the event
    io.emit('online-users-updated', { onlineUserIds: allIds });
  }
};

io.on('connection', (socket) => {
  console.log('[Socket] Connected:', socket.id);

  registerCallHandlers(io, socket, { onlineUsers, app });
  registerGroupCallHandlers(io, socket, { onlineUsers, app });

  socket.on('register', (token) => {
    if (!token) return;
    // The client sends its JWT auth token here (not a bare user id) — verify it
    // server-side and use the decoded id as the registration key. Trusting a
    // client-supplied "userId" directly would let anyone register as, and
    // silently receive the real-time events of, any other user.
    let normalizedUserId;
    try {
      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      normalizedUserId = String(decoded.id);
    } catch {
      console.warn('[Socket] register rejected — invalid or expired token');
      return;
    }

    socket.userId = normalizedUserId;
    const socketIds = onlineUsers.get(normalizedUserId) || new Set();
    socketIds.add(socket.id);
    onlineUsers.set(normalizedUserId, socketIds);
    emitOnlineUsersUpdate();
    console.log(`[Socket] User ${normalizedUserId} registered → ${socket.id}`);
  });

  socket.on('disconnect', () => {
    for (const [userId, socketIds] of onlineUsers.entries()) {
      if (socketIds.has(socket.id)) {
        socketIds.delete(socket.id);
        if (!socketIds.size) {
          onlineUsers.delete(userId);
        } else {
          onlineUsers.set(userId, socketIds);
        }
        console.log(`[Socket] User ${userId} disconnected`);
        emitOnlineUsersUpdate();
        break;
      }
    }
  });

  socket.on('join-room', (conversationId) => {
    socket.join(conversationId);
  });

  socket.on('leave-room', (conversationId) => {
    socket.leave(conversationId);
  });

  socket.on('send-message', async (data) => {
    socket.to(data.conversationId).emit('new-message', data);
  });

  socket.on('typing', (data) => {
    socket.to(data.conversationId).emit('user-typing', data);
  });

  socket.on('stop-typing', (data) => {
    socket.to(data.conversationId).emit('user-stop-typing', data);
  });

  socket.on('message-seen', async (data) => {
    try {
      if (data.userId) {
        const reader = await User.findById(
          data.userId,
          { 'privacy.activity_status.show_read_receipts': 1 }
        ).lean();
        if (reader?.privacy?.activity_status?.show_read_receipts === false) return;
      }
      socket.to(data.conversationId).emit('message-seen-update', data);
    } catch {
      socket.to(data.conversationId).emit('message-seen-update', data);
    }
  });

  socket.on('message-deleted', (data) => {
    socket.to(data.conversationId).emit('message-removed', data);
  });

  socket.on('message-reaction-update', (data) => {
    socket.to(data.conversationId).emit('message-reaction-update', data);
  });

  socket.on('group-member-added', (data) => {
    socket.to(data.conversationId).emit('group-member-added', data);
  });

  socket.on('group-member-removed', (data) => {
    socket.to(data.conversationId).emit('group-member-removed', data);
  });

  // Catch any socket-level errors so they don't bubble up and crash the process
  socket.on('error', (err) => {
    console.error('[Socket] Error on socket', socket.id, err.message);
  });
});

// Make io and onlineUsers accessible inside controllers via req.app.get(...)
app.set('io', io);
app.set('onlineUsers', onlineUsers);
// ──────────────────────────────────────────────────────────────────────────

// ─── MIDDLEWARE ────────────────────────────────────────────────────────────
// Limit JSON body size to 10MB to prevent memory spikes from large payloads.
// The `verify` callback stashes the exact raw bytes on req.rawBody — needed
// by the Razorpay webhook handler, which must HMAC the untouched body rather
// than a re-serialized version of the parsed object (re-serializing can
// reorder keys/whitespace and silently break signature verification).
app.use(express.json({
  limit: '10mb',
  verify: (req, res, buf) => { req.rawBody = buf; },
}));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(passport.initialize());

// Serve uploaded files statically with explicit CORS for HLS manifests/segments.
app.use('/uploads', (req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Methods', 'GET,HEAD,OPTIONS');
  res.header('Access-Control-Allow-Headers', 'Origin, Range, Accept, Content-Type, Authorization');
  res.header('Access-Control-Expose-Headers', 'Content-Length, Content-Range, Accept-Ranges');
  res.header('Cross-Origin-Resource-Policy', 'cross-origin');

  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }

  next();
});

app.use('/assets', express.static(path.join(__dirname, 'src/asset'), {
  setHeaders: (res) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Cross-Origin-Resource-Policy', 'cross-origin');
  },
}));

app.use('/uploads', express.static(path.join(__dirname, 'uploads'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.m3u8')) {
      res.type('application/vnd.apple.mpegurl');
      return;
    }
    if (filePath.endsWith('.ts')) {
      res.type('video/mp2t');
      return;
    }
    if (filePath.endsWith('.m4s')) {
      res.type('video/iso.segment');
    }
  },
}));

// Swagger docs
app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpecs, {
  swaggerOptions: {
    filter: true,        // enables the search/filter bar at the top
    deepLinking: true,   // makes browser back/forward work per operation
  },
  customCss: `
    .swagger-ui .filter-container {
      padding: 10px 20px;
      background: #f7f7f7;
      border-bottom: 1px solid #e0e0e0;
      position: sticky;
      top: 0;
      z-index: 100;
    }
    .swagger-ui .filter-container .operation-filter-input {
      width: 100%;
      max-width: 600px;
      padding: 8px 14px;
      font-size: 14px;
      border: 1px solid #b5b5b5;
      border-radius: 6px;
      outline: none;
      box-shadow: inset 0 1px 3px rgba(0,0,0,.1);
    }
    .swagger-ui .filter-container .operation-filter-input:focus {
      border-color: #4a90e2;
      box-shadow: 0 0 0 2px rgba(74,144,226,.2);
    }
  `,
}));
// ──────────────────────────────────────────────────────────────────────────

// ─── ROUTES ───────────────────────────────────────────────────────────────
app.use('/api/auth',              authRoutes);
app.use('/api/posts',             postRoutes);
app.use('/api/upload',            uploadRoutes);
app.use('/api/users',             userRoutes);
app.use('/api',                   commentRoutes);
app.use('/api/views',             viewRoutes);
app.use('/api/stories',           storyRoutes);
app.use('/api',                   followRoutes);
app.use('/api/vendors',           vendorRoutes);
app.use('/api/members',           memberRoutes);
app.use('/api/admin',             adminRoutes);
app.use('/api/ads',               adRoutes);
app.use('/api/wallet',            walletRoutes);
app.use('/api/notifications',     notificationRoutes);
app.use('/api/v1/member',         memberV1Routes);
app.use('/api/v1/vendor',         vendorV1Routes);
app.use('/api/sales',             salesRoutes);
app.use('/api/vendor-packages',   vendorPackageRoutes);
app.use('/api/email',             emailRoutes);            // <- EMAIL
app.use('/api/reports',           reportRoutes);
app.use('/api/highlights',        highlightRoutes);
app.use('/api/search',            searchRoutes);
app.use('/api/suggestions',       suggestionRoutes);
app.use('/api/content-reports',   contentReportRoutes);
app.use('/api/chat',              chatRoutes);
app.use('/api/notification-preferences', notificationPrefRoutes);
app.use('/api/tweets',           tweetRoutes);
app.use('/api/promote-reels', promoteReelRoutes);
app.use('/api/saved',          savedRoutes);
app.use('/api/influencer-products', influencerProductRoutes);
app.use('/api/marketplace-categories', marketplaceCategoryRoutes);
app.use('/api/marketplace-tags', marketplaceTagRoutes);
app.use('/api/marketplace-banners', marketplacePromoBannerRoutes);
app.use('/api/marketplace-hero-slides', marketplaceHeroSlideRoutes);
app.use('/api/influencer-services', influencerServiceRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/service-bookings', serviceBookingRoutes);
app.use('/api/listing-subscriptions', listingSubscriptionRoutes);
app.use('/api/webhooks', webhookRoutes);
app.use('/api/wishlist', wishlistRoutes);
app.use('/api/calls', callRoutes);
app.use('/api/group-calls', groupCallRoutes);
app.use('/api/addresses', addressRoutes);
app.use('/api/push',          pushTokenRoutes);        // <- PUSH NOTIFICATIONS
app.use('/api/settings',      settingsRoutes);         // <- ACCOUNT SETTINGS
app.use('/api/privacy',       privacyRoutes);          // <- PRIVACY SETTINGS
app.use('/api/sms',           smsRoutes);              // <- SMS OTP
app.use('/api/whatsapp',      whatsappRoutes);         // <- WHATSAPP OTP
app.use('/api/support-queries', supportQueryRoutes);   // <- SUPPORT QUERIES
app.use('/api/location',        locationRoutes);        // <- LOCATION SEARCH
app.use('/api/faq',             faqRoutes);             // <- FAQ
app.use('/api/policies',        policyRoutes);          // <- LEGAL POLICIES
app.use('/api/gift-cards',      giftCardRoutes);        // <- GIFT CARDS
app.use('/api/gift-card-orders', giftCardOrderRoutes);  // <- GIFT CARD ORDERS
app.use('/api/bug-reports',     bugReportRoutes);       // <- BUG REPORTS
app.use('/api/razorpay',        razorpayRoutes);        // <- RAZORPAY DIRECT API


// ── Country / State / City / Language routes ──────────────────────────────
// Flat legacy endpoints  →  GET /api/countries  /api/states  /api/cities  /api/languages
// New nested endpoints   →  GET /api/countries/all
//                           GET /api/countries/:isoCode
//                           GET /api/countries/:isoCode/states
//                           GET /api/countries/:isoCode/states/:stateCode/cities
//                           GET /api/countries/:isoCode/languages
app.use('/api/countries',         countryRoutes);
app.use('/api/states',            countryRoutes);
app.use('/api/cities',            countryRoutes);
app.use('/api/languages',         countryRoutes);

// Health check — used by PM2 / uptime monitors
app.get('/api/health', (req, res) => res.status(200).json({ status: 'ok', uptime: process.uptime() }));

// ─── GLOBAL EXPRESS ERROR HANDLER ─────────────────────────────────────────
// Catches any error passed via next(err) from any route/middleware
app.use((err, req, res, next) => {
  console.error('[Express Error]', err.stack || err.message);
  res.status(err.status || 500).json({
    message: err.message || 'Internal server error',
  });
});
// ──────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 5000;

const startServer = async () => {
  try {
    await connectDB();
    await seedPolicies();
    server.listen(PORT, '0.0.0.0', () => {
      console.log(`[Server] Running on port ${PORT}`);
    });
  } catch (error) {
    console.error('[Server] Failed to start — DB connection error:', error.message);
    process.exit(1);
  }
};

startServer();