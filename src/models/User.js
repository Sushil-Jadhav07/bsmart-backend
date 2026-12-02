const mongoose = require('mongoose');

// Define the User Schema
const userSchema = new mongoose.Schema({
  email: {
    type: String,
    required: [true, 'Please add an email'],
    unique: true,
    trim: true,
    lowercase: true
  },
  password: {
    type: String,
    // required: [true, 'Please add a password'], // Not required for OAuth users
    minlength: 6,
    select: false // Don't return password by default in queries
  },
  googleId: {
    type: String,
    unique: true,
    sparse: true // Allows multiple null values
  },
  appleId: {
    type: String,
    unique: true,
    sparse: true // Allows multiple null values
  },
  provider: {
    type: String,
    enum: ['local', 'google', 'apple'],
    default: 'local'
  },
  username: {
    type: String,
    required: [true, 'Please add a username'],
    unique: true,
    trim: true
  },
  full_name: {
    type: String,
    default: ''
  },
  bio: {
    type: String,
    default: ''
  },
  posts_count: {
    type: Number,
    default: 0
  },
  followers_count: {
    type: Number,
    default: 0
  },
  following_count: {
    type: Number,
    default: 0
  },
  is_active: {
    type: Boolean,
    default: true
  },
  ban_type: {
    type: String,
    enum: ['none', 'temporary', 'permanent'],
    default: 'none',
  },
  ban_until: {
    type: Date,
    default: null,
  },
  ban_reason: {
    type: String,
    default: '',
  },
  banned_by: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
  },
  banned_at: {
    type: Date,
    default: null,
  },
  role: {
    type: String,
    enum: ['member', 'vendor', 'influencer', 'admin', 'sales'],
    default: 'member'
  },
  avatar_url: {
    type: String,
    default: ''
  },
  phone: {
    type: String,
    default: ''
  },
  age: {
    type: Number,
    default: null
  },
  gender: {
    type: String,
    default: ''
  },
  location: {
    name: { type: String, default: '' },
    lat:  { type: Number, default: null },
    lng:  { type: Number, default: null },
  },
  address: {
    address_line1: { type: String, default: '' },
    address_line2: { type: String, default: '' },
    pincode: { type: String, default: '' },
    city: { type: String, default: '' },
    state: { type: String, default: '' },
    country: { type: String, default: '' }
  },
  twoFA: {
    enabled: {
      type: Boolean,
      default: false,
    },
    method: {
      type: String,
      enum: ['email', 'sms', 'whatsapp'],
      default: 'email',
    },
  },
  // For vendor users: store company details snapshot on the user
  company_details: {
    company_name: { type: String, default: '' },
    registered_name: { type: String, default: '' },
    industry: { type: String, default: '' },
    registration_number: { type: String, default: '' },
    tax_id: { type: String, default: '' },
    year_established: { type: String, default: '' },
    company_type: { type: String, default: '' }
  },
  // For influencer users: store their storefront details — separate from
  // vendor's company_details, per the "don't mix vendor and influencer" decision.
  influencer_profile: {
    business_type:      { type: String, default: '' },
    store_name:          { type: String, default: '' },
    store_description:   { type: String, default: '' },
    products_type:        { type: [String], default: [] },
    service_type:         { type: [String], default: [] },
    service_areas:        { type: [String], default: [] },
    languages:             { type: [String], default: [] },
    store_type:            { type: String, default: 'Personal Store' },
    trust_badges:          { type: [String], default: [] },
    // Admin suspension of selling privileges — separate from a full account
    // ban (is_active/ban_type): a suspended influencer can still use the app
    // as a member, just can't create/edit products or services.
    is_suspended:          { type: Boolean, default: false },
    suspension_reason:     { type: String, default: '' },
    suspended_at:          { type: Date, default: null },
    suspended_by:          { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  },
  // ─── Ad Interest Categories ───────────────────────────────────────────────
  // Stores the list of ad categories the user is interested in.
  // Values must come from /src/data/adCategories.js list.
  ad_interests: {
    type: [String],
    default: [],
  },

  isDeleted: {
    type: Boolean,
    default: false
  },
  deletedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },
  deletedAt: {
    type: Date
  },

isPrivate: {
  type: Boolean,
  default: false,
},

followRequests: [
  { type: mongoose.Schema.Types.ObjectId, ref: 'User' }
],

  // ─── Extended Profile Fields ──────────────────────────────────────────────
  website: {
    type: String,
    default: '',
  },
  profession: {
    type: String,
    default: '',
    trim: true,
  },
  date_of_birth: {
    type: Date,
    default: null,
  },
  is_email_verified: {
    type: Boolean,
    default: false,
  },
  is_phone_verified: {
    type: Boolean,
    default: false,
  },

  // ─── Privacy Settings ────────────────────────────────────────────────────
  privacy: {
    // Who can view each section of the profile
    profile_visibility: {
      profile:        { type: String, enum: ['everyone', 'followers_only', 'nobody'], default: 'everyone' },
      posts:          { type: String, enum: ['everyone', 'followers_only', 'nobody'], default: 'everyone' },
      stories:        { type: String, enum: ['everyone', 'followers_only', 'nobody'], default: 'everyone' },
      pulse:          { type: String, enum: ['everyone', 'followers_only', 'nobody'], default: 'everyone' },
      followers_list: { type: String, enum: ['everyone', 'followers_only', 'nobody'], default: 'everyone' },
      following_list: { type: String, enum: ['everyone', 'followers_only', 'nobody'], default: 'everyone' },
    },
    // Activity status visibility
    activity_status: {
      show_online_status:  { type: Boolean, default: true },
      show_last_seen:      { type: Boolean, default: true },
      show_read_receipts:  { type: Boolean, default: true },
    },
    // Follow behaviour
    follow_settings: {
      allow_follow_requests:        { type: Boolean, default: true },
      auto_approve_follow_requests: { type: Boolean, default: false },
    },
    // Who can send direct messages
    messaging_privacy: {
      type: String,
      enum: ['everyone', 'followers_only', 'nobody'],
      default: 'everyone',
    },
    // Search & discovery
    search_discovery: {
      allow_search_by_username: { type: Boolean, default: true },
      allow_search_by_email:    { type: Boolean, default: true },
      allow_search_by_phone:    { type: Boolean, default: true },
      appear_in_suggestions:    { type: Boolean, default: true },
    },
  },

  // ─── Notification Settings ───────────────────────────────────────────────
  notification_settings: {
    push_notifications: { type: Boolean, default: true },
    likes:              { type: Boolean, default: true },
    comments:           { type: Boolean, default: true },
    replies:            { type: Boolean, default: true },
    mentions:           { type: Boolean, default: true },
    tags:               { type: Boolean, default: true },
    shares:             { type: Boolean, default: true },
    new_followers:      { type: Boolean, default: true },
    follow_requests:    { type: Boolean, default: true },
    new_messages:       { type: Boolean, default: true },
    message_requests:   { type: Boolean, default: true },
  },

  // ─── Push Notification Tokens ─────────────────────────────────────────────
  // FCM token sent by the Android APK on login / token refresh
  fcm_token: {
    type: String,
    default: null,
  },
  // AWS SNS endpoint ARN created when FCM token is registered
  sns_endpoint_arn: {
    type: String,
    default: null,
  },
  // Web Push subscription object sent by the browser (VAPID)
  // Shape: { endpoint: String, keys: { p256dh: String, auth: String } }
  web_push_subscription: {
    type: Object,
    default: null,
  },
  // Apple PushKit VoIP token — DIFFERENT from a regular iOS notification
  // token. Required to make the phone ring for incoming calls when the app
  // is backgrounded or killed. Android calling reuses fcm_token above.
  voip_token: {
    type: String,
    default: null,
  },
  // Razorpay Customer id — created once on this user's first subscription
  // purchase (e.g. publishing a service listing) and reused for every
  // subsequent one, so Razorpay doesn't accumulate a duplicate Customer per
  // listing. See src/controllers/listingSubscription.controller.js.
  razorpay_customer_id: {
    type: String,
    default: null,
  },

}, {
  timestamps: true, // Automatically adds createdAt and updatedAt
  toJSON: { virtuals: true },
  toObject: { virtuals: true }
});

// Virtual for vendor profile
userSchema.virtual('vendor_profile', {
  ref: 'Vendor',
  localField: '_id',
  foreignField: 'user_id',
  justOne: true
});

module.exports = mongoose.model('User', userSchema);
