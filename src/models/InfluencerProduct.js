const mongoose = require('mongoose');

const imageSchema = new mongoose.Schema({
  fileName: { type: String, required: true },
  fileUrl:  { type: String },
}, { _id: false });

// Generic variant row — one row per primary value (e.g. "Color: Red"),
// optionally with a dependent axis (e.g. "Size") whose available values for
// THIS row are listed in dependent_values. Stock/price apply to the whole
// row (every dependent value under it shares the same stock/price), matching
// how sellers actually manage inventory per color rather than per exact
// color+size cell. See docs/product-variants.md and b-smart's
// src/data/variantTypes.js for the master list of variant types/values this
// is built from. `color`/`size` are kept as plain denormalized copies (only
// populated when variant_type/dependent_type is literally "Color"/"Size")
// purely so any old database tooling expecting those fields finds something
// sane — the real source of truth is variant_type/value from here on.
const variantSchema = new mongoose.Schema({
  variant_type:     { type: String, required: true },      // e.g. "Color"
  value:            { type: String, required: true },      // e.g. "Red"
  dependent_type:   { type: String, default: '' },          // e.g. "Size"
  dependent_values: { type: [String], default: [] },        // e.g. ["XS","S","M"]
  stock_quantity:   { type: Number, default: 0 },
  price:            { type: Number, default: 0 },
  image:            { type: imageSchema, default: null },
  is_default:       { type: Boolean, default: false },
  is_active:        { type: Boolean, default: true },
  color:            { type: String, default: '' },
  size:             { type: String, default: '' },
}, { _id: false });

const dimensionsSchema = new mongoose.Schema({
  length: { type: Number, required: true },
  width:  { type: Number, required: true },
  height: { type: Number, required: true },
  unit:   { type: String, default: 'cm' },
}, { _id: false });

const influencerProductSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  // ── 1. Product Details ────────────────────────────────────────────────────
  images:            { type: [imageSchema], validate: v => v.length > 0, required: true },
  name:              { type: String, required: true, trim: true, maxlength: 150 },
  // Not required — a product can end up uncategorized if an admin retires
  // the category it was listed under (see marketplaceCategory.controller.js
  // deleteCategory). It stays fully listed either way; this only drives
  // which "Explore By Category" tile it shows up under.
  category:          { type: String, default: '' },
  // Optional, multiple — admin-managed badges like "25% off" / "New" (see
  // marketplaceTag.controller.js). Never required, unlike category.
  tags:              { type: [String], default: [] },
  brand:             { type: String, default: '' },
  short_description: { type: String, required: true, maxlength: 500 },
  key_highlights:    {
    type: [String],
    validate: v => v.length > 0 && v.length <= 5,
    required: true,
  },

  // ── 2. Price & Inventory ───────────────────────────────────────────────────
  mrp:             { type: Number, required: true, min: 0 },
  selling_price:   { type: Number, required: true, min: 0 },
  discount:        { type: Number, default: null }, // percentage — auto-computed if not supplied
  stock_quantity:  { type: Number, required: true, min: 0 },
  seller_sku:      { type: String, required: true },
  track_inventory: { type: Boolean, default: true },
  status:          { type: String, enum: ['active', 'inactive', 'draft', 'out_of_stock'], default: 'active' },
  variants:        { type: [variantSchema], default: [] },

  // ── 3. Delivery & Publish ──────────────────────────────────────────────────
  package_weight:             { type: Number, required: true, min: 0 },
  weight_unit:                { type: String, enum: ['kg', 'g'], default: 'kg' },
  dimensions:                 { type: dimensionsSchema, required: true },
  dispatch_time:              { type: String, required: true },
  hsn_gst:                    { type: String, default: '' },
  country_of_origin:          { type: String, required: true, default: 'India' },
  return_policy:              { type: String, required: true },
  use_store_delivery_settings: { type: Boolean, default: true },
  use_store_return_policy:     { type: Boolean, default: true },
  warranty:                    { type: String, default: 'None' },

  isDeleted: { type: Boolean, default: false },
  deletedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  deletedAt: { type: Date },
}, { timestamps: true });

influencerProductSchema.index({ user_id: 1, isDeleted: 1 });
influencerProductSchema.index({ status: 1, isDeleted: 1, category: 1 });

module.exports = mongoose.model('InfluencerProduct', influencerProductSchema);
