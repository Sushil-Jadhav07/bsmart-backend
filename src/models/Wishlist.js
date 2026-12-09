const mongoose = require('mongoose');

// `item_type` defaults to 'product' so every pre-existing wishlist entry
// (saved back when only products were supported) still reads back correctly
// without a migration — Mongoose applies schema defaults for fields absent
// from the stored document.
const wishlistItemSchema = new mongoose.Schema({
  item_type:  { type: String, enum: ['product', 'service'], default: 'product' },
  product_id: { type: mongoose.Schema.Types.ObjectId, ref: 'InfluencerProduct' },
  service_id: { type: mongoose.Schema.Types.ObjectId, ref: 'InfluencerService' },
  added_at:   { type: Date, default: Date.now },
}, { _id: false });

const wishlistSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  items:   { type: [wishlistItemSchema], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('Wishlist', wishlistSchema);
