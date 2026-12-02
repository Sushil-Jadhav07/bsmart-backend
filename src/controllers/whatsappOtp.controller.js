'use strict';

const { sendWhatsAppTemplate } = require('../services/msg91Whatsapp.service');
const PhoneOtp = require('../models/PhoneOtp');

const ALLOWED_PURPOSES = ['two_factor', 'login_2fa', 'verify_phone'];
const OTP_EXPIRY_MINUTES = 10;

const generateOtp = () => String(Math.floor(100000 + Math.random() * 900000));

// Mirrors sms.controller.js's shape exactly, so any caller that already
// knows how to drive the SMS send/verify pair (purpose-scoped, generic
// phone+otp) can use this one identically. Unlike SMS (verified statelessly
// via MSG91), WhatsApp Authentication templates only deliver the code — we
// generate/store/verify it ourselves via PhoneOtp, same as login 2FA and
// settings' phone verification already do.
const normalizedPurpose = (purpose) => (purpose === 'login_2fa' ? 'two_factor' : purpose);

/**
 * POST /api/whatsapp/send-otp
 * Body: { phone, purpose: 'two_factor' | 'login_2fa' | 'verify_phone' }
 */
exports.sendOtp = async (req, res) => {
  try {
    const { phone, purpose } = req.body;

    if (!phone || !purpose) {
      return res.status(400).json({ message: 'phone and purpose are required' });
    }
    if (!ALLOWED_PURPOSES.includes(purpose)) {
      return res.status(400).json({ message: `Invalid purpose. Allowed: ${ALLOWED_PURPOSES.join(', ')}` });
    }
    if (!/^\+?\d{7,15}$/.test(String(phone).replace(/\s/g, ''))) {
      return res.status(400).json({ message: 'Invalid phone number format' });
    }

    const purposeKey = normalizedPurpose(purpose);
    await PhoneOtp.deleteMany({ phone, purpose: purposeKey });
    const otp = generateOtp();
    const expires_at = new Date(Date.now() + OTP_EXPIRY_MINUTES * 60 * 1000);
    await PhoneOtp.create({ user_id: req.userId || null, phone, otp, purpose: purposeKey, expires_at });

    await sendWhatsAppTemplate({
      to: phone,
      templateName: process.env.MSG91_WA_TEMPLATE_OTP,
      bodyParams: [otp],
    });

    res.json({ message: 'OTP sent successfully' });
  } catch (err) {
    console.error('[WhatsApp OTP] sendOtp error:', err.message);
    res.status(500).json({ message: 'Failed to send OTP', error: err.message });
  }
};

/**
 * POST /api/whatsapp/verify-otp
 * Body: { phone, otp, purpose }
 */
exports.verifyOtp = async (req, res) => {
  try {
    const { phone, otp, purpose } = req.body;

    if (!phone || !otp || !purpose) {
      return res.status(400).json({ message: 'phone, otp, and purpose are required' });
    }

    const purposeKey = normalizedPurpose(purpose);
    const record = await PhoneOtp.findOne({ phone, purpose: purposeKey, used: false }).sort({ createdAt: -1 });
    if (!record) {
      return res.status(400).json({ message: 'Incorrect or expired OTP. Please try again.' });
    }
    if (new Date() > record.expires_at) {
      await record.deleteOne();
      return res.status(400).json({ message: 'Incorrect or expired OTP. Please try again.' });
    }
    if (record.otp !== String(otp)) {
      return res.status(400).json({ message: 'Incorrect or expired OTP. Please try again.' });
    }
    record.used = true;
    await record.save();

    res.json({ verified: true, message: 'OTP verified successfully' });
  } catch (err) {
    console.error('[WhatsApp OTP] verifyOtp error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};
