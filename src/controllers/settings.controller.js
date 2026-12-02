const path         = require('path');
const ExcelJS      = require('exceljs');
const { sendOtpSms, checkOtpSms } = require('../services/msg91.service');
const { sendWhatsAppTemplate } = require('../services/msg91Whatsapp.service');
const User         = require('../models/User');
const Otp          = require('../models/Otp');
const PhoneOtp     = require('../models/PhoneOtp');
const UserSettings = require('../models/UserSettings');
const Post         = require('../models/Post');
const Tweet        = require('../models/tweet.model');
const PromoteReel  = require('../models/PromoteReel');
const Message      = require('../models/Message');
const Conversation = require('../models/Conversation');
const Follow       = require('../models/Follow');
const { sendEmail }  = require('../services/email.service');
const { otpTemplate } = require('../templates/email.templates');
const { makeUploader, getFileUrl } = require('../config/multer');

const BRAND_ARGB = 'FFFA3F5E';
const LOGO_PATH  = path.join(__dirname, '../asset/bsmart_logo.png');

// Same convention used elsewhere (user.controller.js's toUploadsUrl) —
// resolves a stored media fileName/key to a real, loadable URL.
function resolveMediaUrl(baseUrl, value) {
  if (!value) return '';
  const normalized = String(value).trim();
  if (!normalized) return '';
  if (/^https?:\/\//i.test(normalized)) return normalized;

  const cloudfront = (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL)
    ? (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL).replace(/\/+$/, '')
    : null;
  const clean = normalized.replace(/^\/+/, '');
  const key = clean.startsWith('uploads/') ? clean : `uploads/${clean}`;
  return cloudfront ? `${cloudfront}/${key}` : `${baseUrl}/${key}`;
}

function firstPhotoLink(baseUrl, mediaArray) {
  if (!Array.isArray(mediaArray) || mediaArray.length === 0) return '';
  const first = mediaArray[0] || {};
  return resolveMediaUrl(baseUrl, first.fileUrl || first.url || first.fileName);
}

// ─── Multer uploader for profile pictures ────────────────────────────────────
const profileUploader = makeUploader('profile').single('avatar');

// ─── Helpers ─────────────────────────────────────────────────────────────────
const generateOtp = () => String(Math.floor(100000 + Math.random() * 900000));
const otpExpiry   = (minutes = 10) => new Date(Date.now() + minutes * 60 * 1000);

const ALLOWED_GENDERS = ['male', 'female', 'third_gender', 'prefer_not_to_say'];

const sendSmsOtp = (phone) => sendOtpSms(phone);

// ─── GET /api/settings/account ───────────────────────────────────────────────
exports.getAccountSettings = async (req, res) => {
  try {
    const user = await User.findById(req.userId).select(
      'avatar_url full_name username bio website date_of_birth gender ad_interests location ' +
      'email phone profession is_email_verified is_phone_verified'
    ).lean();

    if (!user) return res.status(404).json({ message: 'User not found' });

    res.json({
      personal: {
        avatar_url:    user.avatar_url    || '',
        full_name:     user.full_name     || '',
        username:      user.username      || '',
        bio:           user.bio           || '',
        website:       user.website       || '',
        date_of_birth: user.date_of_birth || null,
        gender:        user.gender        || '',
        interests:     user.ad_interests  || [],
        location:      user.location      || '',
      },
      contact: {
        email:             user.email             || '',
        phone:             user.phone             || '',
        profession:        user.profession         || '',
        is_email_verified: user.is_email_verified ?? false,
        is_phone_verified: user.is_phone_verified ?? false,
      },
    });
  } catch (err) {
    console.error('[Settings] getAccountSettings error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── PATCH /api/settings/account/personal ────────────────────────────────────
exports.updatePersonalInfo = async (req, res) => {
  try {
    const { full_name, username, bio, website, date_of_birth, gender, interests, location } = req.body;
    const updates = {};

    if (full_name !== undefined) updates.full_name = String(full_name).trim();
    if (bio       !== undefined) updates.bio       = String(bio).trim();
    if (website   !== undefined) updates.website   = String(website).trim();
    if (location  !== undefined) updates.location  = String(location).trim();

    if (date_of_birth !== undefined) {
      const dob = new Date(date_of_birth);
      if (isNaN(dob.getTime())) {
        return res.status(400).json({ message: 'Invalid date_of_birth format (use YYYY-MM-DD)' });
      }
      updates.date_of_birth = dob;
    }

    if (gender !== undefined) {
      if (gender !== '' && !ALLOWED_GENDERS.includes(gender)) {
        return res.status(400).json({
          message: `gender must be one of: ${ALLOWED_GENDERS.join(', ')}`,
        });
      }
      updates.gender = gender;
    }

    if (interests !== undefined) {
      if (!Array.isArray(interests)) {
        return res.status(400).json({ message: 'interests must be an array' });
      }
      updates.ad_interests = interests.map(String);
    }

    if (username !== undefined) {
      const trimmed = String(username).trim().toLowerCase();
      if (!trimmed) return res.status(400).json({ message: 'username cannot be empty' });
      const conflict = await User.findOne({ username: trimmed, _id: { $ne: req.userId } }).lean();
      if (conflict) return res.status(409).json({ message: 'Username is already taken' });
      updates.username = trimmed;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No valid fields to update' });
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: updates },
      { new: true, runValidators: true }
    ).select('avatar_url full_name username bio website date_of_birth gender ad_interests location');

    res.json({ message: 'Personal information updated', user });
  } catch (err) {
    console.error('[Settings] updatePersonalInfo error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── POST /api/settings/account/avatar ───────────────────────────────────────
exports.uploadProfilePicture = (req, res) => {
  profileUploader(req, res, async (err) => {
    if (err) {
      return res.status(400).json({ message: err.message || 'Upload failed' });
    }
    if (!req.file) {
      return res.status(400).json({ message: 'No file uploaded' });
    }

    try {
      const avatarUrl = getFileUrl(req, req.file);

      await User.findByIdAndUpdate(req.userId, { avatar_url: avatarUrl });

      res.json({ message: 'Profile picture updated', avatar_url: avatarUrl });
    } catch (saveErr) {
      console.error('[Settings] uploadProfilePicture save error:', saveErr.message);
      res.status(500).json({ message: 'Server error', error: saveErr.message });
    }
  });
};

// ─── PATCH /api/settings/account/contact ─────────────────────────────────────
exports.updateContactInfo = async (req, res) => {
  try {
    const { email, phone, profession } = req.body;
    const updates = {};
    const cleared = {};

    if (email !== undefined) {
      const trimmed = String(email).trim().toLowerCase();
      if (!trimmed) return res.status(400).json({ message: 'email cannot be empty' });
      const conflict = await User.findOne({ email: trimmed, _id: { $ne: req.userId } }).lean();
      if (conflict) return res.status(409).json({ message: 'Email is already registered' });
      updates.email = trimmed;
      cleared.is_email_verified = false; // changing email resets verification
    }

    if (phone !== undefined) {
      const trimmed = String(phone).trim();
      if (!trimmed) return res.status(400).json({ message: 'phone cannot be empty' });
      const conflict = await User.findOne({ phone: trimmed, _id: { $ne: req.userId } }).lean();
      if (conflict) return res.status(409).json({ message: 'Phone number is already registered' });
      updates.phone = trimmed;
      cleared.is_phone_verified = false; // changing phone resets verification
    }

    if (profession !== undefined) {
      updates.profession = String(profession).trim();
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'Provide email, phone, or profession to update' });
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: { ...updates, ...cleared } },
      { new: true }
    ).select('email phone profession is_email_verified is_phone_verified');

    res.json({
      message: 'Contact information updated. Please verify your new email/phone.',
      contact: {
        email:             user.email,
        phone:             user.phone,
        profession:        user.profession,
        is_email_verified: user.is_email_verified,
        is_phone_verified: user.is_phone_verified,
      },
    });
  } catch (err) {
    console.error('[Settings] updateContactInfo error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── POST /api/settings/account/verify-email/send ────────────────────────────
exports.sendEmailOtp = async (req, res) => {
  try {
    const user = await User.findById(req.userId).select('email full_name is_email_verified').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.is_email_verified) {
      return res.status(400).json({ message: 'Email is already verified' });
    }

    // Delete any old pending OTPs for this email + purpose
    await Otp.deleteMany({ email: user.email.toLowerCase(), purpose: 'verify_email' });

    const otp = generateOtp();
    await Otp.create({
      email:     user.email.toLowerCase(),
      otp,
      purpose:   'verify_email',
      expiresAt: otpExpiry(10),
    });

    await sendEmail({
      to:      user.email,
      subject: 'Verify your B-Smart email address',
      html:    otpTemplate({
        full_name:        user.full_name || '',
        otp,
        purpose:          'verify_email',
        expiresInMinutes: 10,
      }),
    });

    res.json({ message: `Verification code sent to ${user.email}` });
  } catch (err) {
    console.error('[Settings] sendEmailOtp error:', err.message);
    res.status(500).json({ message: 'Failed to send OTP', error: err.message });
  }
};

// ─── POST /api/settings/account/verify-email/confirm ─────────────────────────
exports.confirmEmailOtp = async (req, res) => {
  try {
    const { otp } = req.body;
    if (!otp) return res.status(400).json({ message: 'otp is required' });

    const user = await User.findById(req.userId).select('email is_email_verified').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.is_email_verified) {
      return res.status(400).json({ message: 'Email is already verified' });
    }

    const record = await Otp.findOne({
      email:   user.email.toLowerCase(),
      purpose: 'verify_email',
      used:    false,
    });

    if (!record) {
      return res.status(400).json({ message: 'No pending OTP found. Please request a new one.' });
    }
    if (new Date() > record.expiresAt) {
      await record.deleteOne();
      return res.status(400).json({ message: 'OTP has expired. Please request a new one.' });
    }
    if (record.otp !== String(otp)) {
      return res.status(400).json({ message: 'Incorrect OTP. Please try again.' });
    }

    record.used = true;
    await record.save();

    await User.findByIdAndUpdate(req.userId, { is_email_verified: true });

    res.json({ message: 'Email verified successfully', is_email_verified: true });
  } catch (err) {
    console.error('[Settings] confirmEmailOtp error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── POST /api/settings/account/verify-phone/send ────────────────────────────
// Body: { channel?: 'sms' | 'whatsapp' } — defaults to 'sms' (unchanged
// behavior for existing callers). SMS stays stateless via MSG91's own OTP
// Verify API; WhatsApp has no equivalent, so it generates/stores/verifies
// the code ourselves via PhoneOtp, same pattern as login 2FA.
exports.sendPhoneOtp = async (req, res) => {
  try {
    const channel = req.body?.channel === 'whatsapp' ? 'whatsapp' : 'sms';
    const user = await User.findById(req.userId).select('phone is_phone_verified').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (!user.phone) {
      return res.status(400).json({ message: 'No phone number on your account. Add one first under Contact Information.' });
    }
    if (user.is_phone_verified) {
      return res.status(400).json({ message: 'Phone number is already verified' });
    }

    if (channel === 'whatsapp') {
      await PhoneOtp.deleteMany({ phone: user.phone, purpose: 'verify_phone' });
      const otp = generateOtp();
      await PhoneOtp.create({ user_id: req.userId, phone: user.phone, otp, purpose: 'verify_phone', expires_at: otpExpiry(10) });
      await sendWhatsAppTemplate({
        to: user.phone,
        templateName: process.env.MSG91_WA_TEMPLATE_OTP,
        bodyParams: [otp],
      });
    } else {
      await sendSmsOtp(user.phone);
    }

    const masked = user.phone.replace(/(\d{2})\d+(\d{3})/, '$1*****$2');
    res.json({ message: `Verification code sent to ${masked} via ${channel === 'whatsapp' ? 'WhatsApp' : 'SMS'}`, channel });
  } catch (err) {
    console.error('[Settings] sendPhoneOtp error:', err.message);
    res.status(500).json({ message: 'Failed to send OTP', error: err.message });
  }
};

// ─── GET /api/settings/messaging ─────────────────────────────────────────────
exports.getMessagingSettings = async (req, res) => {
  try {
    const doc = await UserSettings.findOne({ user_id: req.userId }).lean();
    const messaging = doc?.messaging ?? {
      auto_download_images:    true,
      auto_download_videos:    false,
      auto_download_documents: false,
    };
    res.json({ success: true, settings: messaging });
  } catch (err) {
    console.error('[Settings] getMessagingSettings error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── PATCH /api/settings/messaging ───────────────────────────────────────────
exports.updateMessagingSettings = async (req, res) => {
  try {
    const { auto_download_images, auto_download_videos, auto_download_documents } = req.body;
    const updates = {};

    if (auto_download_images !== undefined) {
      if (typeof auto_download_images !== 'boolean') {
        return res.status(400).json({ message: 'auto_download_images must be a boolean' });
      }
      updates['messaging.auto_download_images'] = auto_download_images;
    }
    if (auto_download_videos !== undefined) {
      if (typeof auto_download_videos !== 'boolean') {
        return res.status(400).json({ message: 'auto_download_videos must be a boolean' });
      }
      updates['messaging.auto_download_videos'] = auto_download_videos;
    }
    if (auto_download_documents !== undefined) {
      if (typeof auto_download_documents !== 'boolean') {
        return res.status(400).json({ message: 'auto_download_documents must be a boolean' });
      }
      updates['messaging.auto_download_documents'] = auto_download_documents;
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No valid fields to update' });
    }

    const doc = await UserSettings.findOneAndUpdate(
      { user_id: req.userId },
      { $set: updates },
      { new: true, upsert: true, runValidators: true }
    ).lean();

    res.json({ success: true, message: 'Settings updated successfully', settings: doc.messaging });
  } catch (err) {
    console.error('[Settings] updateMessagingSettings error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── POST /api/settings/account/verify-phone/confirm ─────────────────────────
exports.confirmPhoneOtp = async (req, res) => {
  try {
    const { otp } = req.body;
    if (!otp) return res.status(400).json({ message: 'otp is required' });

    const user = await User.findById(req.userId).select('phone is_phone_verified').lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (user.is_phone_verified) {
      return res.status(400).json({ message: 'Phone number is already verified' });
    }

    // WhatsApp codes live in PhoneOtp (we generate/verify them ourselves);
    // SMS codes are verified statelessly via MSG91. Try WhatsApp's local
    // record first — the client doesn't need to tell us which channel it
    // used to send, since a code could only exist in one or the other.
    const whatsappRecord = await PhoneOtp.findOne({ phone: user.phone, purpose: 'verify_phone', used: false }).sort({ createdAt: -1 });
    let approved = false;
    if (whatsappRecord) {
      if (new Date() > whatsappRecord.expires_at) {
        await whatsappRecord.deleteOne();
        return res.status(400).json({ message: 'OTP has expired. Please request a new code.' });
      }
      if (whatsappRecord.otp !== String(otp)) {
        return res.status(400).json({ message: 'Incorrect or expired OTP. Please try again.' });
      }
      whatsappRecord.used = true;
      await whatsappRecord.save();
      approved = true;
    } else {
      approved = await checkOtpSms(user.phone, otp);
    }
    if (!approved) {
      return res.status(400).json({ message: 'Incorrect or expired OTP. Please try again.' });
    }

    await User.findByIdAndUpdate(req.userId, { is_phone_verified: true });

    res.json({ message: 'Phone number verified successfully', is_phone_verified: true });
  } catch (err) {
    console.error('[Settings] confirmPhoneOtp error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── Notification Settings ──────────────────────────────────────────────────

const NOTIFICATION_FIELDS = [
  'push_notifications',
  'likes',
  'comments',
  'replies',
  'mentions',
  'tags',
  'shares',
  'new_followers',
  'follow_requests',
  'new_messages',
  'message_requests',
];

const DEFAULT_NOTIFICATION_SETTINGS = Object.fromEntries(
  NOTIFICATION_FIELDS.map((f) => [f, true])
);

exports.getNotificationSettings = async (req, res) => {
  try {
    const user = await User.findById(req.userId)
      .select('notification_settings')
      .lean();
    if (!user) return res.status(404).json({ message: 'User not found' });

    const saved = user.notification_settings || {};
    const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, ...saved };

    res.json(settings);
  } catch (err) {
    console.error('[Settings] getNotificationSettings error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

exports.updateNotificationSettings = async (req, res) => {
  try {
    const updates = {};
    for (const field of NOTIFICATION_FIELDS) {
      if (typeof req.body[field] === 'boolean') {
        updates[`notification_settings.${field}`] = req.body[field];
      }
    }

    if (Object.keys(updates).length === 0) {
      return res.status(400).json({ message: 'No valid notification fields provided' });
    }

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: updates },
      { new: true }
    ).select('notification_settings').lean();

    if (!user) return res.status(404).json({ message: 'User not found' });

    const saved = user.notification_settings || {};
    const settings = { ...DEFAULT_NOTIFICATION_SETTINGS, ...saved };

    res.json(settings);
  } catch (err) {
    console.error('[Settings] updateNotificationSettings error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── Data & Privacy ──────────────────────────────────────────────────────────

// ─── DELETE /api/settings/account/clear-content ──────────────────────────────
// Does NOT delete the account — soft-deletes every post, reel, tweet, and
// promote reel the user created, clears their chat data (their own sent
// messages, and hides every conversation from their own view), and removes
// every follow connection in both directions (people they follow, and
// people who follow them).
exports.clearMyContent = async (req, res) => {
  try {
    const userId = req.userId;
    const now = new Date();

    // Snapshot follow relationships before removing them — needed to know
    // whose followers_count/following_count must be decremented afterward.
    const [followingDocs, followerDocs] = await Promise.all([
      Follow.find({ follower_id: userId }).select('followed_id').lean(),
      Follow.find({ followed_id: userId }).select('follower_id').lean(),
    ]);
    const followedIds = followingDocs.map((f) => f.followed_id);
    const followerIds = followerDocs.map((f) => f.follower_id);

    const [posts, tweets, promoteReels, messages, conversations, followsRemoved] = await Promise.all([
      Post.updateMany(
        { user_id: userId, isDeleted: false },
        { $set: { isDeleted: true } }
      ),
      Tweet.updateMany(
        { author: userId, isDeleted: false },
        { $set: { isDeleted: true } }
      ),
      PromoteReel.updateMany(
        { user_id: userId, isDeleted: false },
        { $set: { isDeleted: true, deletedBy: userId, deletedAt: now } }
      ),
      Message.updateMany(
        { sender: userId, isDeleted: false },
        { $set: { isDeleted: true, deletedAt: now } }
      ),
      Conversation.updateMany(
        { participants: userId },
        { $addToSet: { deletedFor: userId } }
      ),
      Follow.deleteMany({ $or: [{ follower_id: userId }, { followed_id: userId }] }),
    ]);

    // Keep everyone else's follower/following counters accurate, same
    // convention as the regular unfollow flow in follow.controller.js.
    await Promise.all([
      followedIds.length
        ? User.updateMany({ _id: { $in: followedIds } }, { $inc: { followers_count: -1 } })
        : Promise.resolve(),
      followerIds.length
        ? User.updateMany({ _id: { $in: followerIds } }, { $inc: { following_count: -1 } })
        : Promise.resolve(),
      User.findByIdAndUpdate(userId, { $set: { following_count: 0, followers_count: 0 } }),
    ]);

    res.json({
      success: true,
      message: 'All your posts, reels, tweets, promote reels, chat data, and follow connections have been removed. Your account remains active.',
      removed: {
        posts_and_reels:       posts.modifiedCount,
        tweets:                 tweets.modifiedCount,
        promote_reels:          promoteReels.modifiedCount,
        messages:               messages.modifiedCount,
        conversations_hidden:   conversations.modifiedCount,
        following_removed:      followedIds.length,
        followers_removed:      followerIds.length,
        follow_records_deleted: followsRemoved.deletedCount,
      },
    });
  } catch (err) {
    console.error('[Settings] clearMyContent error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── CSV helpers ──────────────────────────────────────────────────────────────
function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
function csvRow(fields) {
  return fields.map(csvEscape).join(',') + '\r\n';
}

// ─── GET /api/settings/account/export ────────────────────────────────────────
// Downloads a CSV of the current user's profile info plus every post/reel,
// tweet, and promote reel they created, each with its likes/comments counts.
exports.downloadMyData = async (req, res) => {
  try {
    const userId = req.userId;

    const [user, posts, tweets, promoteReels] = await Promise.all([
      User.findById(userId)
        .select('full_name username email phone bio gender date_of_birth location address website createdAt')
        .lean(),
      Post.find({ user_id: userId })
        .select('type caption likes_count comments_count isDeleted createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      Tweet.find({ author: userId })
        .select('content likesCount commentsCount repostsCount isDeleted createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      PromoteReel.find({ user_id: userId })
        .select('caption likes_count comments_count isDeleted createdAt')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    if (!user) return res.status(404).json({ message: 'User not found' });

    const fmtDate = (d) => (d ? new Date(d).toISOString().replace('T', ' ').slice(0, 19) : '');
    const fmtBool = (b) => (b ? 'Yes' : 'No');
    const fmtLocation = (loc) => loc?.name || '';
    const fmtAddress = (addr) => {
      if (!addr) return '';
      return [addr.address_line1, addr.address_line2, addr.city, addr.state, addr.pincode, addr.country]
        .filter(Boolean)
        .join(', ');
    };
    // Excel/Sheets auto-detect long digit-only strings as numbers and mangle
    // them (scientific notation, dropped leading zeros) — this forces text.
    const forceText = (value) => (value ? `="${String(value).replace(/"/g, '""')}"` : '');

    const content = [
      ...posts.map((p) => ({
        content_type: p.type === 'reel' ? 'Reel' : 'Post',
        id: p._id,
        text: p.caption,
        likes: p.likes_count || 0,
        comments: p.comments_count || 0,
        reposts: '',
        deleted: fmtBool(p.isDeleted),
        created_at: fmtDate(p.createdAt),
      })),
      ...tweets.map((t) => ({
        content_type: 'Tweet',
        id: t._id,
        text: t.content,
        likes: t.likesCount || 0,
        comments: t.commentsCount || 0,
        reposts: t.repostsCount || 0,
        deleted: fmtBool(t.isDeleted),
        created_at: fmtDate(t.createdAt),
      })),
      ...promoteReels.map((r) => ({
        content_type: 'Promote Reel',
        id: r._id,
        text: r.caption,
        likes: r.likes_count || 0,
        comments: r.comments_count || 0,
        reposts: '',
        deleted: fmtBool(r.isDeleted),
        created_at: fmtDate(r.createdAt),
      })),
    ].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));

    const totals = {
      Posts:         posts.filter((p) => p.type !== 'reel').length,
      Reels:         posts.filter((p) => p.type === 'reel').length,
      Tweets:        tweets.length,
      'Promote Reels': promoteReels.length,
    };
    const sumLikes = (arr, field) => arr.reduce((s, x) => s + (x[field] || 0), 0);

    let csv = '';

    // ── Report header ──────────────────────────────────────────────────────
    csv += csvRow(['B-Smart - Personal Data Export']);
    csv += csvRow(['Generated On', fmtDate(new Date())]);
    csv += csvRow(['User ID', forceText(userId)]);
    csv += '\r\n';

    // ── Profile information ────────────────────────────────────────────────
    csv += csvRow(['PROFILE INFORMATION']);
    csv += csvRow(['Field', 'Value']);
    csv += csvRow(['Full Name', user.full_name]);
    csv += csvRow(['Username', user.username]);
    csv += csvRow(['Email', user.email]);
    csv += csvRow(['Phone', forceText(user.phone)]);
    csv += csvRow(['Bio', user.bio]);
    csv += csvRow(['Gender', user.gender]);
    csv += csvRow(['Date of Birth', user.date_of_birth ? new Date(user.date_of_birth).toISOString().slice(0, 10) : '']);
    csv += csvRow(['Location', fmtLocation(user.location)]);
    csv += csvRow(['Address', fmtAddress(user.address)]);
    csv += csvRow(['Website', user.website]);
    csv += csvRow(['Account Created', fmtDate(user.createdAt)]);
    csv += '\r\n';

    // ── Content summary ────────────────────────────────────────────────────
    csv += csvRow(['CONTENT SUMMARY']);
    csv += csvRow(['Content Type', 'Total Count', 'Total Likes', 'Total Comments']);
    csv += csvRow(['Posts', totals.Posts, sumLikes(posts.filter((p) => p.type !== 'reel'), 'likes_count'), sumLikes(posts.filter((p) => p.type !== 'reel'), 'comments_count')]);
    csv += csvRow(['Reels', totals.Reels, sumLikes(posts.filter((p) => p.type === 'reel'), 'likes_count'), sumLikes(posts.filter((p) => p.type === 'reel'), 'comments_count')]);
    csv += csvRow(['Tweets', totals.Tweets, sumLikes(tweets, 'likesCount'), sumLikes(tweets, 'commentsCount')]);
    csv += csvRow(['Promote Reels', totals['Promote Reels'], sumLikes(promoteReels, 'likes_count'), sumLikes(promoteReels, 'comments_count')]);
    csv += '\r\n';

    // ── Full content detail — one consistent table ─────────────────────────
    csv += csvRow(['CONTENT DETAILS']);
    csv += csvRow(['Content Type', 'ID', 'Caption / Content', 'Likes', 'Comments', 'Reposts', 'Deleted', 'Created At']);
    content.forEach((c) => {
      csv += csvRow([c.content_type, c.id, c.text, c.likes, c.comments, c.reposts, c.deleted, c.created_at]);
    });

    // UTF-8 BOM — without it, Excel on Windows can mis-render non-ASCII
    // characters (₹, accented names, etc.) and sometimes the whole file.
    const BOM = '﻿';
    const filename = `bsmart-data-export-${userId}-${Date.now()}.csv`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(BOM + csv);
  } catch (err) {
    console.error('[Settings] downloadMyData error:', err.message);
    res.status(500).json({ message: 'Server error', error: err.message });
  }
};

// ─── GET /api/settings/account/export/excel ──────────────────────────────────
// Branded, tab-wise .xlsx version of the data export — B-Smart logo + brand
// color on every sheet, plus a clickable Photo Link column for media posts.
exports.downloadMyDataExcel = async (req, res) => {
  try {
    const userId = req.userId;
    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const [user, posts, tweets, promoteReels] = await Promise.all([
      User.findById(userId)
        .select('full_name username email phone bio gender date_of_birth location address website createdAt')
        .lean(),
      Post.find({ user_id: userId })
        .select('type caption media likes_count comments_count isDeleted createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      Tweet.find({ author: userId })
        .select('content media likesCount commentsCount repostsCount isDeleted createdAt')
        .sort({ createdAt: -1 })
        .lean(),
      PromoteReel.find({ user_id: userId })
        .select('caption media likes_count comments_count isDeleted createdAt')
        .sort({ createdAt: -1 })
        .lean(),
    ]);

    if (!user) return res.status(404).json({ message: 'User not found' });

    const fmtLocationXl = (loc) => loc?.name || '';
    const fmtAddressXl = (addr) => {
      if (!addr) return '';
      return [addr.address_line1, addr.address_line2, addr.city, addr.state, addr.pincode, addr.country]
        .filter(Boolean)
        .join(', ');
    };
    // Excel auto-detects long digit-only strings as numbers (scientific
    // notation, dropped leading zeros) — '@' forces the cell to stay text.
    const asText = (cell, value) => {
      cell.value = value || '';
      cell.numFmt = '@';
    };

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'B-Smart';
    workbook.created = new Date();

    const logoImageId = workbook.addImage({ filename: LOGO_PATH, extension: 'png' });

    const addBrandedHeader = (sheet, subtitle, colSpan) => {
      sheet.addImage(logoImageId, { tl: { col: 0, row: 0 }, ext: { width: 64, height: 64 } });

      sheet.mergeCells(1, 2, 1, colSpan);
      const titleCell = sheet.getCell(1, 2);
      titleCell.value = 'B-Smart';
      titleCell.font = { bold: true, size: 18, color: { argb: BRAND_ARGB } };
      titleCell.alignment = { vertical: 'middle' };

      sheet.mergeCells(2, 2, 2, colSpan);
      const subCell = sheet.getCell(2, 2);
      subCell.value = subtitle;
      subCell.font = { bold: true, size: 12, color: { argb: 'FF555555' } };
      subCell.alignment = { vertical: 'middle' };

      sheet.getRow(1).height = 26;
      sheet.getRow(2).height = 20;
      sheet.getRow(3).height = 8;
    };

    const styleHeaderRow = (row) => {
      row.eachCell((cell) => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: BRAND_ARGB } };
        cell.alignment = { vertical: 'middle', horizontal: 'left' };
      });
      row.height = 22;
    };

    const addLinkCell = (row, colIndex, link) => {
      if (!link) return;
      const cell = row.getCell(colIndex);
      cell.value = { text: 'View Photo', hyperlink: link };
      cell.font = { color: { argb: 'FF0563C1' }, underline: true };
    };

    // ── Sheet: Profile ─────────────────────────────────────────────────────
    const profileSheet = workbook.addWorksheet('Profile');
    profileSheet.columns = [{ width: 22 }, { width: 55 }];
    addBrandedHeader(profileSheet, 'Personal Data Export', 2);
    profileSheet.getRow(4).values = ['Field', 'Value'];
    styleHeaderRow(profileSheet.getRow(4));
    [
      ['User ID', String(userId)],
      ['Full Name', user.full_name || ''],
      ['Username', user.username || ''],
      ['Email', user.email || ''],
      ['Bio', user.bio || ''],
      ['Gender', user.gender || ''],
      ['Date of Birth', user.date_of_birth ? new Date(user.date_of_birth).toISOString().slice(0, 10) : ''],
      ['Location', fmtLocationXl(user.location)],
      ['Address', fmtAddressXl(user.address)],
      ['Website', user.website || ''],
      ['Account Created', user.createdAt ? user.createdAt.toISOString() : ''],
      ['Generated On', new Date().toISOString()],
    ].forEach((r) => profileSheet.addRow(r));
    // Phone as its own row so it can be forced to text (avoids Excel turning
    // it into scientific notation / stripping a leading zero)
    const phoneRow = profileSheet.addRow(['Phone', '']);
    asText(phoneRow.getCell(2), user.phone || '');

    // ── Sheet: Posts & Reels ────────────────────────────────────────────────
    const postsSheet = workbook.addWorksheet('Posts & Reels');
    postsSheet.columns = [
      { width: 10 }, { width: 26 }, { width: 40 }, { width: 16 },
      { width: 10 }, { width: 12 }, { width: 10 }, { width: 22 },
    ];
    addBrandedHeader(postsSheet, 'Posts & Reels', 8);
    postsSheet.getRow(4).values = ['Type', 'ID', 'Caption', 'Photo Link', 'Likes', 'Comments', 'Deleted', 'Created At'];
    styleHeaderRow(postsSheet.getRow(4));
    posts.forEach((p) => {
      const link = firstPhotoLink(baseUrl, p.media);
      const row = postsSheet.addRow([
        p.type === 'reel' ? 'Reel' : 'Post',
        String(p._id),
        p.caption || '',
        link ? 'View Photo' : '',
        p.likes_count || 0,
        p.comments_count || 0,
        p.isDeleted ? 'Yes' : 'No',
        p.createdAt ? p.createdAt.toISOString() : '',
      ]);
      addLinkCell(row, 4, link);
    });

    // ── Sheet: Tweets ───────────────────────────────────────────────────────
    const tweetsSheet = workbook.addWorksheet('Tweets');
    tweetsSheet.columns = [
      { width: 26 }, { width: 50 }, { width: 16 }, { width: 10 },
      { width: 12 }, { width: 12 }, { width: 10 }, { width: 22 },
    ];
    addBrandedHeader(tweetsSheet, 'Tweets', 8);
    tweetsSheet.getRow(4).values = ['ID', 'Content', 'Photo Link', 'Likes', 'Comments', 'Reposts', 'Deleted', 'Created At'];
    styleHeaderRow(tweetsSheet.getRow(4));
    tweets.forEach((t) => {
      const link = firstPhotoLink(baseUrl, t.media);
      const row = tweetsSheet.addRow([
        String(t._id),
        t.content || '',
        link ? 'View Photo' : '',
        t.likesCount || 0,
        t.commentsCount || 0,
        t.repostsCount || 0,
        t.isDeleted ? 'Yes' : 'No',
        t.createdAt ? t.createdAt.toISOString() : '',
      ]);
      addLinkCell(row, 3, link);
    });

    // ── Sheet: Promote Reels ────────────────────────────────────────────────
    const promoSheet = workbook.addWorksheet('Promote Reels');
    promoSheet.columns = [
      { width: 26 }, { width: 40 }, { width: 16 }, { width: 10 },
      { width: 12 }, { width: 10 }, { width: 22 },
    ];
    addBrandedHeader(promoSheet, 'Promote Reels', 7);
    promoSheet.getRow(4).values = ['ID', 'Caption', 'Photo Link', 'Likes', 'Comments', 'Deleted', 'Created At'];
    styleHeaderRow(promoSheet.getRow(4));
    promoteReels.forEach((r) => {
      const link = firstPhotoLink(baseUrl, r.media);
      const row = promoSheet.addRow([
        String(r._id),
        r.caption || '',
        link ? 'View Photo' : '',
        r.likes_count || 0,
        r.comments_count || 0,
        r.isDeleted ? 'Yes' : 'No',
        r.createdAt ? r.createdAt.toISOString() : '',
      ]);
      addLinkCell(row, 3, link);
    });

    const filename = `bsmart-data-export-${userId}-${Date.now()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    await workbook.xlsx.write(res);
    res.end();
  } catch (err) {
    console.error('[Settings] downloadMyDataExcel error:', err.message);
    if (!res.headersSent) {
      res.status(500).json({ message: 'Server error', error: err.message });
    }
  }
};
