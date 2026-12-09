const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const { OAuth2Client } = require('google-auth-library');
const appleSignin = require('apple-signin-auth');
const { sendOtpSms, checkOtpSms } = require('../services/msg91.service');
const { sendWhatsAppTemplate } = require('../services/msg91Whatsapp.service');
const User = require('../models/User');
const Wallet = require('../models/Wallet');
const WalletTransaction = require('../models/WalletTransaction');
const Member = require('../models/Member');
const Vendor = require('../models/Vendor');
const Otp = require('../models/Otp');
const PhoneOtp = require('../models/PhoneOtp');
const Session = require('../models/Session');
const LoginHistory = require('../models/LoginHistory');
const sendNotification = require('../utils/sendNotification');
const { sendEmail } = require('../services/email.service');
const { otpTemplate, passwordChangedTemplate } = require('../templates/email.templates');
const {
  sendWelcomeEmail,
  sendNewVendorAlert,
} = require('./email.controller');

const sendLoginSmsOtp = (phone) => sendOtpSms(phone);

// ─── Session / history helpers ────────────────────────────────────────────────
const createSession = async (userId, token, req) => {
  try {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const ua = req.headers['user-agent'] || '';
    const deviceType = /mobile|android|iphone/i.test(ua) ? 'mobile' : 'web';
    await Session.create({
      user_id:     userId,
      token_hash:  tokenHash,
      device_name: ua.slice(0, 200),
      device_type: deviceType,
      ip:          req.ip || req.headers['x-forwarded-for'] || '',
      location:    '',
      last_active: new Date(),
      expires_at:  new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });
  } catch (err) {
    console.error('[Auth] createSession error:', err.message);
  }
};

const recordLoginHistory = (userId, req, status) => {
  const ua = req.headers['user-agent'] || '';
  LoginHistory.create({
    user_id:     userId,
    device_name: ua.slice(0, 200),
    ip:          req.ip || req.headers['x-forwarded-for'] || '',
    login_at:    new Date(),
    status,
  }).catch((err) => console.error('[Auth] recordLoginHistory error:', err.message));
};

// Exported so the web OAuth passport callbacks in auth.routes.js (which mint
// a JWT directly with `jwt.sign` rather than going through this controller)
// can record a session/history row too — see the Google/Apple callback routes.
exports.createSession = createSession;
exports.recordLoginHistory = recordLoginHistory;

// ─── Coin rewards ──────────────────────────────────────────────────────────
// Shared with config/passport.js (web OAuth signup) so every signup path —
// email/password, native Google/Apple token, and the web OAuth popup —
// grants the same bonus.
const {
  REGISTRATION_BONUS_COINS,
  createWalletWithRegistrationBonus,
  grantDailyRewardIfDue,
} = require('../utils/walletRewards');

const escapeRegex = (value = '') => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const generateToken = (id) => {
  const secret = process.env.JWT_SECRET || 'default_secret_key_change_me';
  return jwt.sign({ id }, secret, { expiresIn: '30d' });
};

const normalizeCompanyDetails = (raw = {}) => {
  const map = {};
  Object.keys(raw || {}).forEach((k) => {
    const norm = String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
    map[norm] = raw[k];
  });

  const pick = (...aliases) => {
    for (const a of aliases) {
      const norm = a.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (map[norm] !== undefined && map[norm] !== null) return map[norm];
    }
    return '';
  };

  const yearRaw = pick('Year Established', 'year_established', 'yearEstablished');
  const year_established = yearRaw !== '' ? String(yearRaw) : '';

  return {
    company_name: pick('company_name', 'companyName'),
    registered_name: pick('Registered Name', 'registered_name', 'registeredName', 'legal_business_name', 'legalBusinessName'),
    industry: pick('industry'),
    registration_number: pick('Registration Number', 'registration_number', 'registrationNumber'),
    tax_id: pick('Tax ID / VAT / GST', 'tax_id', 'taxId', 'tax_id_or_vat', 'taxIdOrVat'),
    year_established,
    company_type: pick('Company Type', 'company_type', 'companyType'),
  };
};

const normalizeAddress = (raw = {}) => {
  const obj = raw && typeof raw === 'object' ? raw : {};
  const toStr = (v) => (v === undefined || v === null) ? '' : String(v);
  return {
    address_line1: toStr(obj.address_line1 ?? obj.addressLine1 ?? obj.address_line_1 ?? obj.addressLine_1),
    address_line2: toStr(obj.address_line2 ?? obj.addressLine2 ?? obj.address_line_2 ?? obj.addressLine_2),
    pincode: toStr(obj.pincode ?? obj.pin_code ?? obj.pinCode ?? obj.zip ?? obj.zipcode),
    city: toStr(obj.city),
    state: toStr(obj.state),
    country: toStr(obj.country),
  };
};

const fireAndForget = (label, promise) => {
  promise.catch((err) => console.error(`[Email] ${label} failed:`, err.message));
};

const getBanMessage = (user) => {
  const now = new Date();
  if (user?.ban_type === 'permanent') {
    return 'This account has been banned forever.';
  }
  if (user?.ban_type === 'temporary' && user?.ban_until) {
    const until = new Date(user.ban_until);
    if (Number.isNaN(until.getTime())) return 'This account has been temporarily banned.';
    if (until > now) {
      return `This account has been banned and will resume after ${until.toUTCString()}.`;
    }
  }
  return 'This account is inactive.';
};

const unblockIfTemporaryBanExpired = async (user) => {
  if (!user || user.is_active !== false || user.ban_type !== 'temporary' || !user.ban_until) return;
  const until = new Date(user.ban_until);
  if (!Number.isNaN(until.getTime()) && until <= new Date()) {
    user.is_active = true;
    user.ban_type = 'none';
    user.ban_until = null;
    user.ban_reason = '';
    user.banned_by = null;
    user.banned_at = null;
    await user.save();
  }
};

const denyIfBanned = async (res, user) => {
  await unblockIfTemporaryBanExpired(user);
  if (user?.is_active === false) {
    return res.status(403).json({
      code: 'ACCOUNT_BANNED',
      ban_type: user.ban_type || 'none',
      ban_until: user.ban_until || null,
      message: getBanMessage(user),
    });
  }
  return null;
};

exports.register = async (req, res) => {
  try {
    const {
      email,
      password,
      username,
      full_name,
      phone,
      age,
      gender,
      location,
      address,
      role,
      company_details,
    } = req.body;

    // 0. Role Validation
    if (role && !['member', 'vendor', 'admin', 'sales'].includes(role)) {
      return res.status(400).json({ message: 'Invalid role. Allowed: member, vendor, admin, sales' });
    }

    // 1. Manual Password Validation
    if (!password || password.length < 6) {
      return res.status(400).json({ message: 'Password is required and must be at least 6 characters' });
    }

    // 2. Check if user exists
    const userExists = await User.findOne({ $or: [{ email }, { username }] });
    if (userExists) {
      return res.status(400).json({ message: 'User with this email or username already exists' });
    }

    // 3. Hash password
    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(password, salt);

    const userRole = role || 'member';

    if (userRole === 'vendor') {
      if (!company_details || !company_details.company_name) {
        return res.status(400).json({ message: 'company_details.company_name is required for vendor role' });
      }
    }

    const normalizedGender = (gender === undefined || gender === null) ? '' : String(gender).toLowerCase().trim();
    if (userRole === 'member' && normalizedGender && !['male', 'female'].includes(normalizedGender)) {
      return res.status(400).json({ message: 'Invalid gender. Allowed: male, female' });
    }

    if (age !== undefined && age !== null) {
      const parsedAge = Number(age);
      if (!Number.isInteger(parsedAge) || parsedAge < 0 || parsedAge > 120) {
        return res.status(400).json({ message: 'Age must be a valid integer between 0 and 120' });
      }
    }

    const memberAddress = userRole === 'member' ? normalizeAddress(address) : undefined;

    const user = await User.create({
      email,
      password: hashedPassword,
      username,
      full_name,
      phone,
      age: (age !== undefined && age !== null) ? Number(age) : null,
      role: userRole,
      gender: userRole === 'member' ? normalizedGender : '',
      location: location || '',
      ...(memberAddress ? { address: memberAddress } : {})
    });

    const wallet = await createWalletWithRegistrationBonus(user._id);

    if (userRole === 'member') {
      await Member.create({ user_id: user._id });
    } else if (userRole === 'sales') {
      const Sales = require('../models/Sales');
      await Sales.create({ user_id: user._id });
    } else if (userRole === 'vendor') {
      const normalizedCompanyDetails = normalizeCompanyDetails(company_details || {});

      await User.findByIdAndUpdate(user._id, { company_details: normalizedCompanyDetails });

      await Vendor.create({
        user_id: user._id,
        business_name: normalizedCompanyDetails.company_name || username,
        company_details: normalizedCompanyDetails,
        business_details: {},
        online_presence: { address: {} },
        social_media_links: {},
        validated: false,
        profile_completion_percentage: 30,
        credits: 0,
        credits_expires_at: null
      });
    }

    let vendorData = null;
    if (userRole === 'vendor') {
      const vendor = await Vendor.findOne({ user_id: user._id });
      if (vendor) {
        vendorData = {
          company_details: vendor.company_details || {},
          credits: vendor.credits || 0,
          profile_completion_percentage: vendor.profile_completion_percentage || 30,
          vendor_validated: vendor.validated === true
        };
      }
    }

    const token = generateToken(user._id);
    await createSession(user._id, token, req);
    recordLoginHistory(user._id, req, 'success');

    res.status(201).json({
      token,
      user: {
        id: user._id,
        email: user.email,
        username: user.username,
        full_name: user.full_name,
        avatar_url: user.avatar_url,
        phone: user.phone,
        age: user.age,
        gender: user.gender,
        location: user.location,
        ...(userRole === 'member' ? { address: user.address } : {}),
        role: user.role,
        isPrivate: user.isPrivate ?? false,   // ← ADDED
        twoFA: {
          enabled: !!user.twoFA?.enabled
        },
        followers_count: user.followers_count,
        following_count: user.following_count,
        wallet: wallet,
        ...(vendorData || {})
      },
      registration_bonus_amount: REGISTRATION_BONUS_COINS,
    });

    fireAndForget('Welcome email', sendWelcomeEmail({
      ...user.toObject(),
      company_details: userRole === 'vendor'
        ? (vendorData?.company_details || normalizeCompanyDetails(company_details || {}))
        : user.company_details,
    }));

    if (userRole === 'vendor') {
      const adminUsers = await User.find({ role: 'admin' }).select('email').lean();
      const companyName = vendorData?.company_details?.company_name
        || company_details?.company_name
        || username;

      adminUsers
        .filter((admin) => admin.email)
        .forEach((admin) => {
          fireAndForget(
            'New vendor admin alert',
            sendNewVendorAlert({
              adminEmail: admin.email,
              company_name: companyName,
              email: user.email,
              registered_at: user.createdAt,
            })
          );
        });
    }

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Google Login
 * @route POST /api/auth/google/token
 * @access Public
 */
exports.googleLogin = async (req, res) => {
  try {
    const { id_token } = req.body;
    if (!id_token) {
      return res.status(400).json({ message: 'id_token is required' });
    }

    const client = new OAuth2Client();
    let ticket;
    try {
      ticket = await client.verifyIdToken({ idToken: id_token });
    } catch (e) {
      console.error('Google token verification failed:', e.message);
      return res.status(401).json({ message: 'Invalid Google token' });
    }

    const payload = ticket.getPayload();
    const { email, name, picture, sub: googleId } = payload;

    if (!email) {
      return res.status(400).json({ message: 'Google token does not contain email' });
    }

    let user = await User.findOne({ email });
    const isNewUser = !user;

    const bannedGoogle = await denyIfBanned(res, user);
    if (bannedGoogle) return;

    if (!user) {
      const randomPassword = Math.random().toString(36).slice(-8) + Math.random().toString(36).slice(-8);
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(randomPassword, salt);

      const username = email.split('@')[0] + Math.floor(Math.random() * 1000);

      user = await User.create({
        email,
        username,
        full_name: name,
        avatar_url: picture,
        password: hashedPassword,
        role: 'member'
      });

      await createWalletWithRegistrationBonus(user._id);
      await Member.create({ user_id: user._id });

      fireAndForget('Welcome email', sendWelcomeEmail(user));
    }

    const token = generateToken(user._id);
    await createSession(user._id, token, req);
    recordLoginHistory(user._id, req, 'success');

    res.json({
      token,
      user: {
        id: user._id,
        email: user.email,
        username: user.username,
        full_name: user.full_name,
        avatar_url: user.avatar_url,
        age: user.age,
        gender: user.gender,
        location: user.location,
        role: user.role,
        isPrivate: user.isPrivate ?? false,   // ← ADDED
        twoFA: {
          enabled: !!user.twoFA?.enabled
        },
        createdAt: user.createdAt
      },
      ...(isNewUser ? { registration_bonus_amount: REGISTRATION_BONUS_COINS } : {}),
    });

  } catch (error) {
    console.error('Google login error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Login or register with an Apple identity token (native app flow)
// @route   POST /api/auth/apple/token
// @access  Public
exports.appleLogin = async (req, res) => {
  try {
    const { identity_token, full_name, email: bodyEmail } = req.body;
    if (!identity_token) {
      return res.status(400).json({ message: 'identity_token is required' });
    }

    // Native iOS sign-in issues tokens with aud = app bundle id; the web
    // flow issues tokens with aud = the Services ID. Accept either.
    const audiences = [process.env.APPLE_CLIENT_ID, process.env.APPLE_BUNDLE_ID].filter(Boolean);

    let payload;
    try {
      payload = await appleSignin.verifyIdToken(identity_token, {
        audience: audiences.length ? audiences : undefined,
      });
    } catch (e) {
      console.error('Apple token verification failed:', e.message);
      return res.status(401).json({ message: 'Invalid Apple token' });
    }

    const { sub: appleId, email: tokenEmail } = payload;
    const email = tokenEmail || bodyEmail || null;

    let user = await User.findOne({ appleId });
    if (!user && email) {
      user = await User.findOne({ email });
      if (user) {
        user.appleId = appleId;
        await user.save();
      }
    }

    const bannedApple = await denyIfBanned(res, user);
    if (bannedApple) return;

    const isNewUser = !user;
    if (!user) {
      // Apple only sends an email the first time a user authorizes this app
      // (unless "Hide My Email" gives a stable private-relay address).
      // Without one there's no way to create or later look up the account.
      if (!email) {
        return res.status(400).json({ message: 'Apple token does not contain an email and none was provided' });
      }

      const randomPassword = Math.random().toString(36).slice(-8) + Math.random().toString(36).slice(-8);
      const salt = await bcrypt.genSalt(10);
      const hashedPassword = await bcrypt.hash(randomPassword, salt);

      const baseUsername = (full_name || email.split('@')[0]).replace(/\s+/g, '').toLowerCase();
      const username = `${baseUsername}${Math.floor(Math.random() * 1000)}`;

      user = await User.create({
        appleId,
        email,
        username,
        full_name: full_name || username,
        password: hashedPassword,
        provider: 'apple',
        role: 'member'
      });

      await createWalletWithRegistrationBonus(user._id);
      await Member.create({ user_id: user._id });

      fireAndForget('Welcome email', sendWelcomeEmail(user));
    }

    const token = generateToken(user._id);

    res.json({
      token,
      user: {
        id: user._id,
        email: user.email,
        username: user.username,
        full_name: user.full_name,
        avatar_url: user.avatar_url,
        age: user.age,
        gender: user.gender,
        location: user.location,
        role: user.role,
        isPrivate: user.isPrivate ?? false,
        twoFA: {
          enabled: !!user.twoFA?.enabled
        },
        createdAt: user.createdAt
      },
      ...(isNewUser ? { registration_bonus_amount: REGISTRATION_BONUS_COINS } : {}),
    });

  } catch (error) {
    console.error('Apple login error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Login user
// @route   POST /api/auth/login
// @access  Public
exports.login = async (req, res) => {
  try {
    const { email, password, otp, identifier } = req.body;
    const loginIdentifier = String(identifier || email || '').trim();

    if (!loginIdentifier || !password) {
      return res.status(400).json({ message: 'Identifier and password are required' });
    }

    const identifierRegex = new RegExp(`^${escapeRegex(loginIdentifier)}$`, 'i');
    const user = await User.findOne({
      $or: [
        { email: identifierRegex },
        { username: identifierRegex },
        { phone: loginIdentifier }
      ]
    }).select('+password');

    if (!user) {
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.password);

    if (!isMatch) {
      recordLoginHistory(user._id, req, 'failed');
      return res.status(400).json({ message: 'Invalid credentials' });
    }

    const bannedLogin = await denyIfBanned(res, user);
    if (bannedLogin) return;

    if (user.twoFA?.enabled) {
      const twoFAMethod = user.twoFA?.method || 'email';

      if (!otp) {
        if (twoFAMethod === 'sms') {
          const phone = user.phone;
          if (!phone) {
            return res.status(400).json({ message: 'No phone number on file for SMS 2FA. Please use email method.' });
          }
          await sendLoginSmsOtp(phone);
          return res.status(200).json({
            requires_2fa: true,
            message: 'A verification code has been sent to your phone.',
            user: {
              id: user._id,
              email: user.email,
              username: user.username,
              full_name: user.full_name,
              role: user.role,
              twoFA: { enabled: true, method: 'sms' },
            },
          });
        } else if (twoFAMethod === 'whatsapp') {
          const phone = user.phone;
          if (!phone) {
            return res.status(400).json({ message: 'No phone number on file for WhatsApp 2FA. Please use email method.' });
          }
          await PhoneOtp.deleteMany({ phone, purpose: 'two_factor' });
          const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
          const expires_at = new Date(Date.now() + 10 * 60 * 1000);
          await PhoneOtp.create({ user_id: user._id, phone, otp: generatedOtp, purpose: 'two_factor', expires_at });
          await sendWhatsAppTemplate({
            to: phone,
            templateName: process.env.MSG91_WA_TEMPLATE_OTP,
            bodyParams: [generatedOtp],
          });
          return res.status(200).json({
            requires_2fa: true,
            message: 'A verification code has been sent to your WhatsApp.',
            user: {
              id: user._id,
              email: user.email,
              username: user.username,
              full_name: user.full_name,
              role: user.role,
              twoFA: { enabled: true, method: 'whatsapp' },
            },
          });
        } else {
          const normalizedEmail = user.email.toLowerCase();
          await Otp.deleteMany({ email: normalizedEmail, purpose: 'two_factor' });
          const generatedOtp = String(Math.floor(100000 + Math.random() * 900000));
          const expiresAt = new Date(Date.now() + 10 * 60 * 1000);
          await Otp.create({ email: normalizedEmail, otp: generatedOtp, purpose: 'two_factor', expiresAt });
          await sendEmail({
            to: user.email,
            subject: 'Your B-Smart login verification code',
            html: otpTemplate({ full_name: user.full_name || '', otp: generatedOtp, purpose: 'two_factor', expiresInMinutes: 10 }),
          });
          return res.status(200).json({
            requires_2fa: true,
            message: 'A verification code has been sent to your email.',
            email: user.email,
            user: {
              id: user._id,
              email: user.email,
              username: user.username,
              full_name: user.full_name,
              role: user.role,
              twoFA: { enabled: true, method: 'email' },
            },
          });
        }
      }

      // OTP provided — verify against the correct channel
      if (twoFAMethod === 'sms') {
        const phone = user.phone;
        const approved = await checkOtpSms(phone, otp);
        if (!approved) {
          return res.status(400).json({ message: 'Incorrect or expired OTP. Please try again.' });
        }
      } else if (twoFAMethod === 'whatsapp') {
        const phone = user.phone;
        const record = await PhoneOtp.findOne({ phone, purpose: 'two_factor', used: false }).sort({ createdAt: -1 });
        if (!record) {
          return res.status(400).json({ message: 'Invalid or expired OTP. Please request a new login code.' });
        }
        if (new Date() > record.expires_at) {
          await record.deleteOne();
          return res.status(400).json({ message: 'OTP has expired. Please log in again to request a new code.' });
        }
        if (record.otp !== String(otp)) {
          return res.status(400).json({ message: 'Incorrect OTP. Please try again.' });
        }
        record.used = true;
        await record.save();
      } else {
        const normalizedEmail = user.email.toLowerCase();
        const record = await Otp.findOne({ email: normalizedEmail, purpose: 'two_factor', used: false }).sort({ createdAt: -1 });
        if (!record) {
          return res.status(400).json({ message: 'Invalid or expired OTP. Please request a new login code.' });
        }
        if (new Date() > record.expiresAt) {
          await record.deleteOne();
          return res.status(400).json({ message: 'OTP has expired. Please log in again to request a new code.' });
        }
        if (record.otp !== String(otp)) {
          return res.status(400).json({ message: 'Incorrect OTP. Please try again.' });
        }
        record.used = true;
        await record.save();
      }
    }

    const dailyReward = await grantDailyRewardIfDue(user._id);
    const wallet = await Wallet.findOne({ user_id: user._id });

    try {
      const admins = await User.find({ role: 'admin' }).select('_id').lean();
      for (const admin of admins) {
        if (admin._id.toString() !== user._id.toString()) {
          await sendNotification(req.app, {
            recipient: admin._id,
            sender: user._id,
            type: 'login_alert',
            message: `${user.username} (${user.role}) just logged in`,
            link: `/admin/users/${user._id}`
          });
        }
      }
    } catch (notifErr) {
      console.error('Login alert notification error:', notifErr);
    }

    let vendorPayload = {};
    if (user.role === 'vendor') {
      const vendor = await Vendor.findOne({ user_id: user._id });
      if (vendor) {
        vendorPayload = {
          company_details: vendor.company_details || {},
          credits: vendor.credits || 0,
          profile_completion_percentage: vendor.profile_completion_percentage || 0,
          vendor_validated: vendor.validated === true
        };
      }
    }

    const token = generateToken(user._id);
    await createSession(user._id, token, req);
    recordLoginHistory(user._id, req, 'success');

    res.json({
      token,
      user: {
        id: user._id,
        email: user.email,
        username: user.username,
        full_name: user.full_name,
        avatar_url: user.avatar_url,
        phone: user.phone,
        age: user.age,
        gender: user.gender,
        location: user.location,
        role: user.role,
        isPrivate: user.isPrivate ?? false,
        twoFA: {
          enabled: !!user.twoFA?.enabled,
          method:  user.twoFA?.method || 'email',
        },
        followers_count: user.followers_count,
        following_count: user.following_count,
        wallet: wallet,
        ...vendorPayload
      },
      daily_reward_granted: dailyReward.granted,
      daily_reward_amount: dailyReward.amount,
    });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

// @desc    Get current user profile
// @route   GET /api/auth/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    const user = req.user;

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const bannedMe = await denyIfBanned(res, user);
    if (bannedMe) return;

    const wallet = await Wallet.findOne({ user_id: user._id });

    let vendorData = null;
    if (user.role === 'vendor') {
      const vendor = await Vendor.findOne({ user_id: user._id });
      if (vendor) {
        vendorData = {
          company_details: vendor.company_details || {},
          profile_completion_percentage: vendor.profile_completion_percentage || 30,
          vendor_validated: vendor.validated === true
        };
      }
    }

    const userData = user.toObject();
    if (userData.password) delete userData.password;

    if (user.age !== undefined) {
      userData.age = user.age;
    }

    if (wallet) {
      userData.wallet = wallet;
    }

    userData.twoFA = {
      enabled: !!user.twoFA?.enabled,
      method:  user.twoFA?.method || 'email',
    };

    // isPrivate is already included via toObject() — ensure it's always a boolean
    userData.isPrivate = userData.isPrivate ?? false;   // ← ADDED

    // ad_interests — always return an array (field added for interest/ad targeting)
    userData.ad_interests = Array.isArray(userData.ad_interests) ? userData.ad_interests : [];

    if (vendorData) {
      Object.assign(userData, vendorData);
    }

    res.json(userData);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

/**
 * Change password
 * @route POST /api/auth/change-password
 * @access Private
 */
exports.changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword, user_id } = req.body;

    const targetUserId = user_id || req.userId;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Please provide both current and new passwords' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'New password must be at least 6 characters long' });
    }

    const user = await User.findById(targetUserId).select('+password');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) {
      return res.status(400).json({ message: 'Invalid current password' });
    }

    const salt = await bcrypt.genSalt(10);
    const hashedPassword = await bcrypt.hash(newPassword, salt);

    user.password = hashedPassword;
    await user.save();

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ message: 'Server error', error: error.message });
  }
};

exports.forgotPasswordCheck = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email) return res.status(400).json({ message: 'Email is required' });

    const user = await User.findOne({ email: email.toLowerCase() })
      .select('email full_name twoFA isDeleted');

    if (!user || user.isDeleted)
      return res.status(404).json({ message: 'No account found with this email.' });

    if (!user.twoFA?.enabled)
      return res.status(403).json({
        message: '2FA is not enabled on this account. You must enable 2FA to reset your password. Please contact support.',
        twoFA_required: true,
      });

    await Otp.deleteMany({ email: user.email, purpose: 'forgot_password_2fa' });

    const otp = String(Math.floor(100000 + Math.random() * 900000));
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    await Otp.create({ email: user.email, otp, purpose: 'forgot_password_2fa', expiresAt });

    await sendEmail({
      to: user.email,
      subject: 'Your B-Smart password reset verification code',
      html: otpTemplate({ full_name: user.full_name || '', otp, purpose: 'forgot_password_2fa', expiresInMinutes: 10 }),
    });

    return res.json({ success: true, message: 'A verification code has been sent to your email.', email: user.email });
  } catch (err) {
    console.error('[Auth] forgotPasswordCheck error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

exports.forgotPasswordVerifyAndReset = async (req, res) => {
  try {
    const { email, otp, newPassword } = req.body;

    if (!email || !otp || !newPassword)
      return res.status(400).json({ message: 'email, otp and newPassword are required' });

    if (newPassword.length < 6)
      return res.status(400).json({ message: 'New password must be at least 6 characters' });

    const record = await Otp.findOne({ email: email.toLowerCase(), purpose: 'forgot_password_2fa', used: false });

    if (!record)
      return res.status(400).json({ message: 'Invalid or expired OTP. Please request a new one.' });

    if (new Date() > record.expiresAt) {
      await record.deleteOne();
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }

    if (record.otp !== String(otp))
      return res.status(400).json({ message: 'Incorrect OTP. Please try again.' });

    record.used = true;
    await record.save();

    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const salt = await bcrypt.genSalt(10);
    user.password = await bcrypt.hash(newPassword, salt);
    await user.save();

    sendEmail({
      to: user.email,
      subject: 'Your B-Smart password was changed',
      html: passwordChangedTemplate({ full_name: user.full_name }),
    }).catch(err => console.error('[Auth] passwordChanged email failed:', err.message));

    return res.json({ success: true, message: 'Password reset successfully. You can now log in.' });
  } catch (err) {
    console.error('[Auth] forgotPasswordVerifyAndReset error:', err);
    return res.status(500).json({ message: 'Server error' });
  }
};

// ─── Session Management ───────────────────────────────────────────────────────

/**
 * GET /api/auth/sessions
 * Returns all active sessions for the current user.
 * The current session is flagged with isCurrent: true.
 */
exports.getSessions = async (req, res) => {
  try {
    const sessions = await Session.find({ user_id: req.userId, is_active: true })
      .sort({ last_active: -1 })
      .lean();

    res.json({
      sessions: sessions.map((s) => ({
        _id:         s._id,
        device_name: s.device_name,
        device_type: s.device_type,
        ip:          s.ip,
        location:    s.location,
        last_active: s.last_active,
        created_at:  s.createdAt,
        isCurrent:   req.tokenHash ? s.token_hash === req.tokenHash : false,
      })),
    });
  } catch (err) {
    console.error('[Auth] getSessions error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

/**
 * DELETE /api/auth/sessions/:sessionId
 * Revoke a specific session. Cannot revoke the current session.
 */
exports.deleteSession = async (req, res) => {
  try {
    const session = await Session.findOne({ _id: req.params.sessionId, user_id: req.userId });
    if (!session) return res.status(404).json({ message: 'Session not found' });

    if (req.tokenHash && session.token_hash === req.tokenHash) {
      return res.status(400).json({ message: 'Cannot revoke your current session. Use logout instead.' });
    }

    session.is_active = false;
    await session.save();

    res.json({ message: 'Session revoked successfully' });
  } catch (err) {
    console.error('[Auth] deleteSession error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

/**
 * GET /api/auth/login-history
 * Returns the last 50 login attempts for the current user.
 */
exports.getLoginHistory = async (req, res) => {
  try {
    const history = await LoginHistory.find({ user_id: req.userId })
      .sort({ login_at: -1 })
      .limit(50)
      .lean();

    res.json({ history });
  } catch (err) {
    console.error('[Auth] getLoginHistory error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

/**
 * POST /api/auth/logout-all
 * Invalidates all sessions for the current user except the current one.
 */
exports.logoutAll = async (req, res) => {
  try {
    const filter = { user_id: req.userId, is_active: true };
    if (req.tokenHash) filter.token_hash = { $ne: req.tokenHash };
    await Session.updateMany(filter, { is_active: false });
    res.json({ message: 'All other sessions have been logged out' });
  } catch (err) {
    console.error('[Auth] logoutAll error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};
