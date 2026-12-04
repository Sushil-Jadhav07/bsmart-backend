const mongoose = require('mongoose');

// Replaces the old hardcoded CATEGORIES / SERVICE_CATEGORIES arrays that
// used to live in the frontend. Admin-managed so categories can be added,
// renamed, or retired without a code deploy.
const marketplaceCategorySchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
  },
  // Products and services have always had separate category lists —
  // kept as separate documents (not a shared name) so e.g. "Other" can
  // exist independently for each.
  type: {
    type: String,
    enum: ['product', 'service'],
    required: true,
  },
  // Optional — lets the buyer-facing category tiles show an icon/color
  // without the frontend hardcoding a name→icon map (only 2 of the 4
  // original hardcoded categories ever had one).
  icon: { type: String, default: '' },
  color: { type: String, default: '' },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

marketplaceCategorySchema.index({ name: 1, type: 1 }, { unique: true });

module.exports = mongoose.model('MarketplaceCategory', marketplaceCategorySchema);
