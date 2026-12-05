const mongoose = require('mongoose');

// Admin-managed badges like "25% off", "New", "Bestseller" that a seller can
// optionally attach — multiple at once — to a product or service. Same
// mechanism as MarketplaceCategory, except a listing's `tags` is an array
// and nothing here is required.
const marketplaceTagSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  type: {
    type: String,
    enum: ['product', 'service'],
    required: true,
  },
  color: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

marketplaceTagSchema.index({ name: 1, type: 1 }, { unique: true });

module.exports = mongoose.model('MarketplaceTag', marketplaceTagSchema);
