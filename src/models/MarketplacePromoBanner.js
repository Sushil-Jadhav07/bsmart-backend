const mongoose = require('mongoose');

// Admin-managed promotional banner cards shown at the top of the b-smart
// marketplace (e.g. "Extra 25% off on creator collection", "Beauty
// Essential 50% OFF"). Each banner links somewhere — usually a tag-filtered
// marketplace view (see MarketplaceTag) so a banner can promote a specific
// admin-managed tag, but `ctaLink` is free-form so it can point anywhere
// (a wallet/rewards page, a category, an external URL, etc).
const marketplacePromoBannerSchema = new mongoose.Schema({
  title:       { type: String, required: true, trim: true },   // e.g. "Special Creator offers"
  highlight:   { type: String, required: true, trim: true },   // e.g. "Extra 25% OFF" — the big bold line
  description: { type: String, default: '' },                  // e.g. "on creator collection"
  ctaText:     { type: String, default: 'Explore Deals' },
  ctaLink:     { type: String, required: true, trim: true },   // internal path or external URL
  image: {
    fileName: { type: String, default: '' },
    fileUrl:  { type: String, default: '' },
  },
  // Used when there's no image (a flat-color card like a rewards promo), and
  // as a fallback tint if the image fails to load.
  backgroundColor: { type: String, default: '' },
  // 'light' = dark text (flat light-colored card), 'dark' = white text (photo
  // banner or a dark-colored card). Defaults applied client-side if unset.
  theme: { type: String, enum: ['light', 'dark'], default: 'dark' },
  // 'large' spans two grid rows in the frontend's masonry-style layout.
  size:     { type: String, enum: ['large', 'small'], default: 'small' },
  order:    { type: Number, default: 0 },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

marketplacePromoBannerSchema.index({ isActive: 1, order: 1 });

module.exports = mongoose.model('MarketplacePromoBanner', marketplacePromoBannerSchema);
