const mongoose = require('mongoose');

const cartItemSchema = new mongoose.Schema({
  product_id: { type: mongoose.Schema.Types.ObjectId, ref: 'InfluencerProduct', required: true },
  quantity:   { type: Number, required: true, min: 1, default: 1 },
  // The ONE variant the buyer actually chose (contrast with
  // InfluencerProduct.variants, where dependent_values is an array of
  // options still available to pick from).
  variant: {
    variant_type:     { type: String, default: '' },
    value:            { type: String, default: '' },
    dependent_type:   { type: String, default: '' },
    dependent_value:  { type: String, default: '' },
    color:            { type: String, default: '' }, // back-compat denormalized copy, see InfluencerProduct.js
    size:             { type: String, default: '' },
  },
  added_at: { type: Date, default: Date.now },
}, { _id: false });

const cartSchema = new mongoose.Schema({
  user_id: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  items:   { type: [cartItemSchema], default: [] },
}, { timestamps: true });

module.exports = mongoose.model('Cart', cartSchema);
