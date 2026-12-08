const mongoose = require('mongoose');

// Admin-managed slides for the marketplace's main hero carousel (the big
// full-bleed banner at the very top of the Marketplace page) — replaces the
// old hardcoded headline/description/background photos. Shown in a Swiper
// carousel on the frontend; the search bar overlaid on it stays unchanged.
const marketplaceHeroSlideSchema = new mongoose.Schema({
  title:       { type: String, required: true, trim: true },  // e.g. "Discover products & services from creators"
  description: { type: String, default: '' },
  image: {
    fileName: { type: String, required: true },
    fileUrl:  { type: String, required: true },
  },
  order:    { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

marketplaceHeroSlideSchema.index({ isActive: 1, order: 1 });

module.exports = mongoose.model('MarketplaceHeroSlide', marketplaceHeroSlideSchema);
