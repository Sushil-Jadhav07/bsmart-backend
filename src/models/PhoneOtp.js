const mongoose = require('mongoose');

const phoneOtpSchema = new mongoose.Schema({
  // Optional — login and register OTPs happen before a user is authenticated
  // (and register OTPs may happen before the account even exists), so this
  // can't be required the way it was when this model only served the
  // already-logged-in "verify my phone" settings flow.
  user_id: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: false,
  },
  phone: {
    type: String,
    required: true,
  },
  otp: {
    type: String,
    required: true,
  },
  purpose: {
    type: String,
    enum: ['two_factor', 'verify_phone', 'login', 'register'],
    required: true,
  },
  expires_at: {
    type: Date,
    required: true,
  },
  used: {
    type: Boolean,
    default: false,
  },
}, { timestamps: true });

// MongoDB TTL — auto-deletes document when expires_at is reached
phoneOtpSchema.index({ expires_at: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('PhoneOtp', phoneOtpSchema);
