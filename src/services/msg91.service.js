'use strict';

/**
 * MSG91 OTP service — manages OTP send + verify via MSG91's OTP API.
 * Same contract as the twilio.service.js it replaces: `sendOtpSms`,
 * `checkOtpSms`, `toE164`. MSG91 generates, stores, and checks the code on
 * its own side (like Twilio Verify did) — nothing is stored in our DB.
 *
 * Env vars required:
 *   MSG91_AUTH_KEY     – from MSG91 dashboard → API → Auth Key
 *   MSG91_OTP_TEMPLATE_ID – the DLT-approved template's Template ID
 *                           (the one whose content contains ##OTP##)
 *
 * Docs: https://docs.msg91.com/reference/send-otp
 */

const axios = require('axios');

const BASE_URL = 'https://control.msg91.com/api/v5/otp';
const OTP_LENGTH = 6; // matches the 6-digit input boxes already in the frontend

const authHeaders = () => {
  const authkey = process.env.MSG91_AUTH_KEY;
  if (!authkey) throw new Error('MSG91_AUTH_KEY is not configured in .env');
  return { authkey, 'Content-Type': 'application/json' };
};

/**
 * Normalise any Indian or international phone to E.164 (no leading "+" —
 * MSG91 expects the mobile param as countrycode+number with no "+").
 *   "9876543210"    → "919876543210"
 *   "+919876543210" → "919876543210"
 */
const toE164 = (phone) => {
  const digits = String(phone).replace(/\D/g, '');
  if (digits.length === 10) return `91${digits}`;
  return digits;
};

/**
 * Send OTP via MSG91.
 *
 * @param {string} phone – any format, auto-normalised
 * @returns {Promise<{ status: string, to: string }>}
 */
const sendOtpSms = async (phone) => {
  const templateId = process.env.MSG91_OTP_TEMPLATE_ID;
  if (!templateId) throw new Error('MSG91_OTP_TEMPLATE_ID is not configured in .env');

  const mobile = toE164(phone);
  const { data } = await axios.post(BASE_URL, null, {
    headers: authHeaders(),
    params: { mobile, template_id: templateId, otp_length: OTP_LENGTH },
  });

  if (data.type !== 'success') {
    throw new Error(data.message || 'MSG91 failed to send OTP');
  }

  return { status: 'pending', to: mobile };
};

/**
 * Check OTP via MSG91.
 * Returns true if approved, false if wrong/expired.
 *
 * @param {string} phone – same number used in sendOtpSms
 * @param {string} code  – 6-digit code entered by the user
 * @returns {Promise<boolean>}
 */
const checkOtpSms = async (phone, code) => {
  const mobile = toE164(phone);
  try {
    const { data } = await axios.get(`${BASE_URL}/verify`, {
      headers: authHeaders(),
      params: { mobile, otp: String(code) },
    });
    return data.type === 'success';
  } catch (err) {
    // MSG91 returns 4xx with a { type: 'error' } body for a wrong/expired
    // code — that's a normal "not approved" outcome, not a server error.
    if (err.response && err.response.data && err.response.data.type === 'error') {
      return false;
    }
    throw err;
  }
};

module.exports = { sendOtpSms, checkOtpSms, toE164 };
