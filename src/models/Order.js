const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product_id: { type: mongoose.Schema.Types.ObjectId, ref: 'InfluencerProduct', required: true },
  seller_id:  { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }, // snapshot of product.user_id

  // Snapshots — kept even if the product is later edited/deleted
  name:  { type: String, required: true },
  image: { type: String, default: '' },
  // The one variant actually bought — mongoose.Schema.Types.Mixed so this
  // keeps whatever shape it was given at order time; new orders use the
  // generic {variant_type, value, dependent_type, dependent_value} shape
  // (see Cart.js), historical orders placed before that still have the old
  // flat {color, size} shape. Both are read correctly by variantLabel()
  // (b-smart's src/utils/variantLabel.js / the admin dashboard's own copy)
  // rather than migrated, since rewriting completed order records isn't safe.
  variant: { type: mongoose.Schema.Types.Mixed, default: {} },

  unit_price: { type: Number, required: true },
  quantity:   { type: Number, required: true, min: 1 },
  subtotal:   { type: Number, required: true },
}, { _id: false });

const addressSchema = new mongoose.Schema({
  name:          { type: String, default: '' },
  phone:         { type: String, default: '' },
  address_line1: { type: String, default: '' },
  address_line2: { type: String, default: '' },
  city:          { type: String, default: '' },
  state:         { type: String, default: '' },
  pincode:       { type: String, default: '' },
  country:       { type: String, default: 'India' },
}, { _id: false });

const orderSchema = new mongoose.Schema({
  order_number: { type: String, required: true, unique: true, index: true },
  user_id:      { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

  items: { type: [orderItemSchema], validate: v => v.length > 0, required: true },

  subtotal_amount: { type: Number, required: true },
  shipping_fee:    { type: Number, default: 0 },
  total_amount:    { type: Number, required: true },
  currency:        { type: String, default: 'INR' },

  // Coins are applied first; Razorpay only covers what's left. coins_used
  // is not deducted from the wallet until payment (including any Razorpay
  // remainder) is actually confirmed — see verifyPayment.
  payment_method:  { type: String, enum: ['razorpay', 'wallet', 'hybrid'], required: true },
  coins_used:      { type: Number, default: 0 },
  razorpay_amount: { type: Number, default: 0 },
  payment_status: { type: String, enum: ['pending', 'paid', 'failed', 'refunded'], default: 'pending' },
  razorpay_order_id:   { type: String, default: null },
  razorpay_payment_id: { type: String, default: null, index: true },
  razorpay_signature:  { type: String, default: null },
  wallet_transaction_id: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTransaction', default: null },

  order_status: {
    type: String,
    enum: ['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled'],
    default: 'pending',
  },
  shipping_address: { type: addressSchema, required: true },

  // ── Fulfillment checklist (seller's "Fulfill order" panel) ──────────────────
  confirmed_items: { type: Boolean, default: false },
  packed:          { type: Boolean, default: false },
  courier:         { type: String, default: '' },
  tracking_number: { type: String, default: '' },
  notify_customer: { type: Boolean, default: true },

  placed_at:        { type: Date, default: null },
  shipped_at:       { type: Date, default: null },
  delivered_at:     { type: Date, default: null },
  cancelled_at:      { type: Date, default: null },
  cancelled_reason: { type: String, default: '' },
  // Set when a cancellation's automatic Razorpay refund failed; the order stays
  // payment_status 'paid' so it can be refunded manually from the dashboard.
  refund_failed:    { type: Boolean, default: false, index: true },
  refund_error:     { type: String, default: '' },
}, { timestamps: true });

orderSchema.index({ user_id: 1, createdAt: -1 });
orderSchema.index({ 'items.seller_id': 1, createdAt: -1 });

module.exports = mongoose.model('Order', orderSchema);
