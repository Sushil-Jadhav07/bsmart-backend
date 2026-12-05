const mongoose = require('mongoose');

const imageSchema = new mongoose.Schema({
  fileName: { type: String, required: true },
  fileUrl:  { type: String },
}, { _id: false });

const subserviceSchema = new mongoose.Schema({
  name:        { type: String, default: '' },
  description: { type: String, default: '', maxlength: 200 },
  hours:       { type: Number, default: 0 },
  price:       { type: Number, default: 0 },
  sqft:        { type: Number, default: 0 }, // area this variant covers, e.g. "500 sqft" pricing tier
  // When true, a customer can pick more than one unit of this specific
  // subservice (e.g. 4x Tap repair) — see allow_multiple on the booking's
  // subservice snapshot (ServiceBooking.js / ServiceOrder.js) for how a
  // requested quantity is validated against this flag.
  allow_multiple: { type: Boolean, default: false },
  images: { type: [imageSchema], default: [] },
}, { _id: false });

const timeSlotSchema = new mongoose.Schema({
  start: { type: String, required: true }, // "09:00"
  end:   { type: String, required: true }, // "17:00"
}, { _id: false });

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

const weeklyAvailabilitySchema = {};
for (const day of WEEKDAYS) {
  weeklyAvailabilitySchema[day] = { type: [timeSlotSchema], default: [] }; // empty = Unavailable
}

// One-off exception for a specific calendar date — takes priority over
// weekly_availability for that date only, without touching the recurring
// weekly schedule. Empty slots = the whole date is blocked; non-empty slots
// = only these custom hours are bookable that date (replaces, not adds to,
// whatever weekly_availability would normally say for that weekday).
const DATE_OVERRIDE_REASONS = ['unavailable', 'fully_booked', 'on_leave', 'custom'];

const dateOverrideSchema = new mongoose.Schema({
  date:   { type: Date, required: true },
  slots:  { type: [timeSlotSchema], default: [] },
  reason: { type: String, enum: DATE_OVERRIDE_REASONS, default: 'unavailable' },
  // Only meaningful when reason === 'custom' — free text the owner enters.
  custom_reason: { type: String, default: '', maxlength: 200 },
}, { _id: false });

const influencerServiceSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  // ── 1. Service Details ─────────────────────────────────────────────────────
  images:            { type: [imageSchema], default: [] }, // optional, unlike products
  name:              { type: String, required: true, trim: true, maxlength: 150 },
  // Not required — a service can end up uncategorized if an admin retires
  // the category it was listed under (see marketplaceCategory.controller.js
  // deleteCategory). It stays fully listed either way; this only drives
  // which "Explore By Category" tile it shows up under.
  category:          { type: String, default: '' },
  // Optional, multiple — admin-managed badges like "25% off" / "New" (see
  // marketplaceTag.controller.js). Never required, unlike category.
  tags:              { type: [String], default: [] },
  provider:          { type: String, default: '' },
  short_description: { type: String, required: true, maxlength: 500 },
  key_highlights:    {
    type: [String],
    validate: v => v.length > 0 && v.length <= 5,
    required: true,
  },

  // ── 2. Pricing ──────────────────────────────────────────────────────────────
  price:       { type: Number, required: true, min: 0 },
  rate_type:   { type: String, enum: ['starting_from', 'fixed', 'per_hour', 'per_session'], required: true },
  duration:    { type: String, default: '' }, // e.g. "1 hour", "30 mins" — how long the service takes; optional
  // When true, the Pricing step uses the subservices table (variant-based
  // pricing) instead of the flat price/rate/duration above; when false the
  // flat fields are what customers actually book against.
  has_variants: { type: Boolean, default: false },
  // Base-service equivalent of a subservice's allow_multiple — only
  // meaningful when has_variants is false.
  allow_multiple: { type: Boolean, default: false },
  subservices: { type: [subserviceSchema], default: [] },

  // ── 3. Availability & Publish ────────────────────────────────────────────────
  service_method: { type: String, enum: ['at_customer_location', 'online', 'at_my_location'], required: true },
  // General hours this service can be booked within, e.g. 09:00–17:00 — a
  // simple top-level window, separate from the detailed per-day weekly_availability.
  service_time: { type: timeSlotSchema, required: true },
  // Coverage areas for THIS service specifically — separate from the seller's
  // store-wide influencer_profile.service_areas, since one seller can offer
  // different services in different areas.
  service_area: { type: [String], validate: v => v.length > 0, required: true },
  weekly_availability: { type: weeklyAvailabilitySchema, default: {} },
  date_overrides: { type: [dateOverrideSchema], default: [] },
  visible_to_customers: { type: Boolean, default: true },
  status: { type: String, enum: ['active', 'inactive', 'draft'], default: 'active' },

  isDeleted: { type: Boolean, default: false },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  deletedAt: { type: Date },
}, { timestamps: true });

influencerServiceSchema.index({ user_id: 1, isDeleted: 1 });
influencerServiceSchema.index({ visible_to_customers: 1, status: 1, isDeleted: 1, category: 1 });

module.exports = mongoose.model('InfluencerService', influencerServiceSchema);
module.exports.WEEKDAYS = WEEKDAYS;
