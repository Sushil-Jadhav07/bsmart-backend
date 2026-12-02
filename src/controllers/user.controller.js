const User = require('../models/User');
const Post = require('../models/Post');
const Comment = require('../models/Comment');
const Vendor = require('../models/Vendor');
const PromoteReel = require('../models/PromoteReel');
const Tweet = require('../models/tweet.model');
const InfluencerProduct = require('../models/InfluencerProduct');
const InfluencerService = require('../models/InfluencerService');
const Follow = require('../models/Follow');
const PostView = require('../models/PostView');
const SavedPost = require('../models/SavedPost');
const StoryItem = require('../models/StoryItem');
const StoryView = require('../models/StoryView');
const mongoose = require('mongoose');
const { checkSections } = require('../utils/privacyGuard');

// Helper to transform post with fileUrl (duplicated from post.controller.js to avoid dependency issues)
const transformPost = (post, baseUrl) => {
  const postObj = post.toObject ? post.toObject() : post;
  const cloudfront = (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL)
    ? (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL).replace(/\/+$/, '')
    : null;
  const toUploadsUrl = (value) => {
    if (!value) return '';
    const raw = String(value).trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) {
      if (cloudfront && raw.includes('api.bebsmart.in/uploads/')) {
        return raw.replace(/https?:\/\/api\.bebsmart\.in\/uploads\//, `${cloudfront}/uploads/`);
      }
      return raw;
    }
    const clean = raw.replace(/^\/+/, '');
    const key = clean.startsWith('uploads/') || clean.startsWith('uploads\\') ? clean.replace(/^uploads[/\\]/i, '') : clean;
    if (cloudfront) return `${cloudfront}/uploads/${key}`;
    return `${baseUrl}/uploads/${key}`;
  };

  if (postObj.media && Array.isArray(postObj.media)) {
    postObj.media = postObj.media.map(item => ({
      ...item,
      fileUrl: toUploadsUrl(item.fileUrl || item.url || item.fileName)
    }));
  }

  return postObj;
};

// @desc    Get all users with their posts, comments, and likes
// @route   GET /api/auth/users
// @access  Private
exports.getAllUsers = async (req, res) => {
  try {
    const users = await User.find()
      .select('-password')
      .sort({ createdAt: -1 });

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const result = [];
    for (const user of users) {
      const posts = await Post.find({ user_id: user._id })
        .sort({ createdAt: -1 });

      const enrichedPosts = [];
      for (const post of posts) {
        const transformed = transformPost(post, baseUrl);
        const commentsRaw = await Comment.find({ post_id: post._id }).sort({ createdAt: -1 });
        transformed.comments = commentsRaw.map(c => {
          const obj = c.toObject ? c.toObject() : c;
          obj.comment_id = obj._id;
          return obj;
        });
        enrichedPosts.push(transformed);
      }

      const userObj = user.toObject();
      userObj.gender   = (userObj.gender   !== undefined && userObj.gender   !== null) ? String(userObj.gender)   : '';
      userObj.location = { name: userObj.location?.name || '', lat: userObj.location?.lat ?? null, lng: userObj.location?.lng ?? null };
      userObj.isPrivate = userObj.isPrivate ?? false;   // ← ADDED
      result.push({
        ...userObj,
        posts: enrichedPosts
      });
    }

    res.json(result);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get user profile by ID
// @route   GET /api/users/:id
// @access  Public
exports.getUserById = async (req, res) => {
  try {
    const userId = req.params.id;

    // 1. Fetch User
    const user = await User.findById(userId).select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // ── Privacy check on the profile itself ───────────────────────────────────
    const viewerId = req.userId || null;
    const isOwner  = viewerId && String(viewerId) === String(userId);
    if (!isOwner && req.user?.role !== 'admin') {
      const { profile: canViewProfile } = await checkSections(viewerId, user, ['profile']);
      if (!canViewProfile) {
        return res.status(403).json({
          message: 'This profile is private',
          privacy_blocked: true,
          user: {
            _id: user._id,
            username: user.username,
            full_name: user.full_name,
            avatar_url: user.avatar_url,
          },
        });
      }
    }

    const vendor = await Vendor.findOne({ user_id: userId }).select('validated _id').lean();
    const validated = vendor ? !!vendor.validated : false;
    const obj = user.toObject ? user.toObject() : user;

    // Force gender and location to always be present as strings for ALL roles
    obj.gender   = (obj.gender   !== undefined && obj.gender   !== null) ? String(obj.gender)   : '';
    obj.location = { name: obj.location?.name || '', lat: obj.location?.lat ?? null, lng: obj.location?.lng ?? null };
    obj.website  = obj.website  || '';
    obj.bio      = obj.bio      || '';

    obj.isPrivate          = obj.isPrivate          ?? false;
    obj.is_email_verified  = obj.is_email_verified  ?? false;
    obj.is_phone_verified  = obj.is_phone_verified  ?? false;
    obj.date_of_birth      = obj.date_of_birth      || null;

    // ad_interests — always return an array
    obj.ad_interests = Array.isArray(obj.ad_interests) ? obj.ad_interests : [];

    obj.validated = validated;
    if (vendor) {
      obj.vendor_id = vendor._id;
    }

    // ── Flat privacy fields for frontend button/UI control ─────────────────────
    const pv = obj.privacy || {};
    obj.messaging_privacy     = pv.messaging_privacy || 'everyone';
    obj.allow_follow_requests = pv.follow_settings?.allow_follow_requests !== false;
    obj.activity_status = {
      show_online_status:  pv.activity_status?.show_online_status  !== false,
      show_last_seen:      pv.activity_status?.show_last_seen       !== false,
      show_read_receipts:  pv.activity_status?.show_read_receipts   !== false,
    };

    if (req.user?.role === 'admin') {
      const [summaryAgg] = await Post.aggregate([
        {
          $match: {
            user_id: new mongoose.Types.ObjectId(userId),
            isDeleted: { $ne: true },
          },
        },
        {
          $group: {
            _id: null,
            posts_count: { $sum: { $cond: [{ $eq: ['$type', 'post'] }, 1, 0] } },
            reels_count: { $sum: { $cond: [{ $eq: ['$type', 'reel'] }, 1, 0] } },
            likes_count_total: { $sum: { $ifNull: ['$likes_count', 0] } },
            comments_count_total: { $sum: { $ifNull: ['$comments_count', 0] } },
            views_count_total: { $sum: { $ifNull: ['$views_count', 0] } },
            unique_views_count_total: { $sum: { $ifNull: ['$unique_views_count', 0] } },
          },
        },
      ]);

      obj.summary = {
        posts_count: summaryAgg?.posts_count || 0,
        reels_count: summaryAgg?.reels_count || 0,
        likes_count_total: summaryAgg?.likes_count_total || 0,
        comments_count_total: summaryAgg?.comments_count_total || 0,
        views_count_total: summaryAgg?.views_count_total || 0,
        unique_views_count_total: summaryAgg?.unique_views_count_total || 0,
      };
    }

    res.json(obj);

  } catch (error) {
    console.error(error);
    if (error.kind === 'ObjectId') {
      return res.status(404).json({ message: 'User not found' });
    }
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get user profile by username
// @route   GET /api/users/username/:username
// @access  Public
exports.getUserByUsername = async (req, res) => {
  try {
    const username = req.params.username;

    // 1. Fetch User by username
    const user = await User.findOne({ username }).select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    // ── Privacy check on the profile itself ───────────────────────────────────
    const viewerIdByUsername = req.userId || null;
    const isOwnerByUsername  = viewerIdByUsername && String(viewerIdByUsername) === String(user._id);
    if (!isOwnerByUsername && req.user?.role !== 'admin') {
      const { profile: canViewProfile } = await checkSections(viewerIdByUsername, user, ['profile']);
      if (!canViewProfile) {
        return res.status(403).json({
          message: 'This profile is private',
          privacy_blocked: true,
          user: {
            _id: user._id,
            username: user.username,
            full_name: user.full_name,
            avatar_url: user.avatar_url,
          },
        });
      }
    }

    const vendor = await Vendor.findOne({ user_id: user._id }).select('validated _id').lean();
    const validated = vendor ? !!vendor.validated : false;
    const obj = user.toObject ? user.toObject() : user;

    // Force gender and location to always be present as strings for ALL roles
    obj.gender   = (obj.gender   !== undefined && obj.gender   !== null) ? String(obj.gender)   : '';
    obj.location = { name: obj.location?.name || '', lat: obj.location?.lat ?? null, lng: obj.location?.lng ?? null };
    obj.website  = obj.website  || '';
    obj.bio      = obj.bio      || '';

    obj.isPrivate          = obj.isPrivate          ?? false;
    obj.is_email_verified  = obj.is_email_verified  ?? false;
    obj.is_phone_verified  = obj.is_phone_verified  ?? false;
    obj.date_of_birth      = obj.date_of_birth      || null;

    // ad_interests — always return an array
    obj.ad_interests = Array.isArray(obj.ad_interests) ? obj.ad_interests : [];

    obj.validated = validated;
    if (vendor) {
      obj.vendor_id = vendor._id;
    }

    // ── Flat privacy fields for frontend button/UI control ─────────────────────
    const pvByUsername = obj.privacy || {};
    obj.messaging_privacy     = pvByUsername.messaging_privacy || 'everyone';
    obj.allow_follow_requests = pvByUsername.follow_settings?.allow_follow_requests !== false;
    obj.activity_status = {
      show_online_status:  pvByUsername.activity_status?.show_online_status  !== false,
      show_last_seen:      pvByUsername.activity_status?.show_last_seen       !== false,
      show_read_receipts:  pvByUsername.activity_status?.show_read_receipts   !== false,
    };

    if (req.user?.role === 'admin') {
      const [summaryAgg] = await Post.aggregate([
        {
          $match: {
            user_id: user._id,
            isDeleted: { $ne: true },
          },
        },
        {
          $group: {
            _id: null,
            posts_count: { $sum: { $cond: [{ $eq: ['$type', 'post'] }, 1, 0] } },
            reels_count: { $sum: { $cond: [{ $eq: ['$type', 'reel'] }, 1, 0] } },
            likes_count_total: { $sum: { $ifNull: ['$likes_count', 0] } },
            comments_count_total: { $sum: { $ifNull: ['$comments_count', 0] } },
            views_count_total: { $sum: { $ifNull: ['$views_count', 0] } },
            unique_views_count_total: { $sum: { $ifNull: ['$unique_views_count', 0] } },
          },
        },
      ]);

      obj.summary = {
        posts_count: summaryAgg?.posts_count || 0,
        reels_count: summaryAgg?.reels_count || 0,
        likes_count_total: summaryAgg?.likes_count_total || 0,
        comments_count_total: summaryAgg?.comments_count_total || 0,
        views_count_total: summaryAgg?.views_count_total || 0,
        unique_views_count_total: summaryAgg?.unique_views_count_total || 0,
      };
    }

    res.json(obj);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.getUserPostsDetails = async (req, res) => {
  try {
    const userId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }

    const owner = await User.findById(userId).select('privacy').lean();
    if (!owner) return res.status(404).json({ message: 'User not found' });

    const viewerIdPD = req.userId || null;
    const isOwnerPD  = viewerIdPD && String(viewerIdPD) === String(userId);
    let privacyPD = { posts: true, pulse: true };
    if (!isOwnerPD) {
      privacyPD = await checkSections(viewerIdPD, owner, ['posts', 'pulse']);
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const [postsRaw, promoteReelsRaw, tweetsRaw] = await Promise.all([
      privacyPD.posts
        ? Post.find({ user_id: userId, isDeleted: { $ne: true } })
            // Pinned posts first (most recently pinned first among those);
            // unpinned posts (pinned_at: null) sort after, newest first.
            .sort({ pinned_at: -1, createdAt: -1 })
            .populate('user_id', 'username full_name avatar_url followers_count following_count gender location')
        : [],
      privacyPD.pulse
        ? PromoteReel.find({ user_id: userId, isDeleted: { $ne: true } })
            .sort({ createdAt: -1 })
            .populate('user_id', 'username full_name avatar_url')
        : [],
      privacyPD.posts
        ? Tweet.find({ author: userId, isDeleted: false, parentTweet: null })
            .sort({ createdAt: -1 })
            .populate('author', 'username full_name avatar_url')
        : [],
    ]);

    // Enrich posts with comments
    const enriched = [];
    for (const post of postsRaw) {
      const p = transformPost(post, baseUrl);
      const comments = await Comment.find({ post_id: post._id }).sort({ createdAt: -1 });
      p.comments = comments;
      enriched.push(p);
    }

    // Transform promote reels and tweets with media URLs
    const promoteReels = promoteReelsRaw.map((pr) => withMediaUrls(pr, baseUrl));
    const tweets = tweetsRaw.map((t) => {
      const obj = t.toObject ? t.toObject() : t;
      // Resolve tweet media URLs
      if (Array.isArray(obj.media)) {
        obj.media = obj.media.map((m) => ({
          ...m,
          fileUrl: toUploadsUrl(baseUrl, m?.url || m?.fileName),
        }));
      }
      return obj;
    });

    return res.json({
      posts: enriched,
      promote_reels: promoteReels,
      tweets,
    });
  } catch (error) {
    console.error('[User] getUserPostsDetails error:', error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Get user profile content in one payload (posts, reels, promote reels, tweets)
// @route   GET /api/users/:id/profile-content
// @access  Public
exports.getUserProfileContent = async (req, res) => {
  try {
    const userId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }

    const owner = await User.findById(userId).select('privacy').lean();
    if (!owner) {
      return res.status(404).json({ message: 'User not found' });
    }

    // ── Per-section privacy check ──────────────────────────────────────────────
    const viewerIdPC = req.userId || null;
    const isOwnerPC  = viewerIdPC && String(viewerIdPC) === String(userId);
    let privacy = { posts: true, pulse: true };
    if (!isOwnerPC) {
      privacy = await checkSections(viewerIdPC, owner, ['posts', 'pulse']);
    }

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit || 20)));

    // Only query sections the viewer is allowed to see
    const [postsRaw, reelsRaw, promoteReelsRaw, tweetsRaw] = await Promise.all([
      privacy.posts
        ? Post.find({ user_id: userId, type: 'post', isDeleted: { $ne: true } })
            .sort({ pinned_at: -1, createdAt: -1 }).limit(limit)
            .populate('user_id', 'username full_name avatar_url')
        : [],
      privacy.pulse
        ? Post.find({ user_id: userId, type: 'reel', isDeleted: { $ne: true } })
            .sort({ pinned_at: -1, createdAt: -1 }).limit(limit)
            .populate('user_id', 'username full_name avatar_url')
        : [],
      privacy.pulse
        ? PromoteReel.find({ user_id: userId, isDeleted: { $ne: true } })
            .sort({ createdAt: -1 }).limit(limit)
            .populate('user_id', 'username full_name avatar_url')
        : [],
      privacy.posts
        ? Tweet.find({ author: userId, isDeleted: false, parentTweet: null })
            .sort({ createdAt: -1 }).limit(limit)
            .populate('author', 'username full_name avatar_url')
        : [],
    ]);

    // withMediaUrls is shared across content types that don't all have
    // pinned_at (PromoteReel/Tweet) — add is_pinned only for posts/reels.
    const posts = postsRaw.map((p) => ({ ...withMediaUrls(p, baseUrl), is_pinned: !!p.pinned_at }));
    const reels = reelsRaw.map((r) => ({ ...withMediaUrls(r, baseUrl), is_pinned: !!r.pinned_at }));
    const promoteReels = promoteReelsRaw.map((pr) => withMediaUrls(pr, baseUrl));
    const tweets = tweetsRaw.map((t) => withMediaUrls(t, baseUrl));

    return res.json({
      user_id: userId,
      privacy_restricted: {
        posts: !privacy.posts,
        pulse: !privacy.pulse,
      },
      counts: {
        posts: posts.length,
        reels: reels.length,
        promote_reels: promoteReels.length,
        tweets: tweets.length
      },
      data: {
        posts,
        reels,
        promote_reels: promoteReels,
        tweets
      }
    });
  } catch (error) {
    console.error('[User] getUserProfileContent error:', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Aggregate insights for one user's own account — totals across
//          their posts, top-performing posts, and daily follower growth.
// @route   GET /api/users/:id/insights
// @access  Private (owner only)
exports.getUserInsights = async (req, res) => {
  try {
    const userId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }
    // Account-wide insights are private to the owner, same as per-post insights.
    if (!req.userId || String(req.userId) !== String(userId)) {
      return res.status(403).json({ message: 'Not authorized to view this account’s insights' });
    }

    const owner = await User.findById(userId).select('followers_count following_count').lean();
    if (!owner) return res.status(404).json({ message: 'User not found' });

    const baseUrl = `${req.protocol}://${req.get('host')}`;

    const posts = await Post.find({ user_id: userId, isDeleted: { $ne: true } })
      .select('type caption media likes_count comments_count views_count createdAt')
      .lean();

    const totals = posts.reduce((acc, p) => {
      acc.posts += 1;
      acc.views += p.views_count || 0;
      acc.likes += p.likes_count || 0;
      acc.comments += p.comments_count || 0;
      return acc;
    }, { posts: 0, views: 0, likes: 0, comments: 0 });

    const topPosts = [...posts]
      .sort((a, b) => (b.views_count || 0) - (a.views_count || 0))
      .slice(0, 5)
      .map((p) => withMediaUrls(p, baseUrl));

    // Fuller content list for a library-style table — most recent first,
    // capped at 20 so the payload stays bounded for a very active account.
    const recentContent = [...posts]
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, 20)
      .map((p) => withMediaUrls(p, baseUrl));

    // Follower growth — last 30 days, daily buckets, built from real Follow
    // event timestamps (genuine time series, not a fabricated trend). Note:
    // an unfollow deletes its row, so a day's "new followers" count here
    // can't retroactively reflect someone who later unfollowed.
    const since = new Date();
    since.setDate(since.getDate() - 29);
    since.setHours(0, 0, 0, 0);
    const followEvents = await Follow.aggregate([
      { $match: { followed_id: new mongoose.Types.ObjectId(userId), createdAt: { $gte: since } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } },
    ]);
    const countsByDay = Object.fromEntries(followEvents.map((e) => [e._id, e.count]));
    const followerGrowth = [];
    for (let i = 0; i < 30; i++) {
      const d = new Date(since);
      d.setDate(d.getDate() + i);
      const key = d.toISOString().slice(0, 10);
      followerGrowth.push({ date: key, new_followers: countsByDay[key] || 0 });
    }

    // Reel-viewer reach, posting-time heatmap, and top territories — all
    // built from PostView, which only exists for reels (no per-viewer log
    // exists for image posts), so these three are honestly scoped to "reel
    // viewers", not the whole content library.
    const ownedReelIds = posts.filter((p) => p.type === 'reel').map((p) => p._id);
    const reelViews = ownedReelIds.length
      ? await PostView.aggregate([
        { $match: { post_id: { $in: ownedReelIds } } },
        {
          $lookup: {
            from: 'users',
            localField: 'user_id',
            foreignField: '_id',
            as: 'viewer',
          },
        },
        { $unwind: { path: '$viewer', preserveNullAndEmptyArrays: true } },
        // User.location is a {name, lat, lng} object, not a plain string —
        // project the place name, never the raw object.
        { $project: { user_id: 1, createdAt: 1, location: { $cond: [{ $in: ['$viewer.location.name', [null, '']] }, 'Unknown', '$viewer.location.name'] } } },
      ])
      : [];

    // Posting-time heatmap — 7 days x 24 hours, in IST (fixed +5:30 offset;
    // this app's user base is India-centric, matching every other IST
    // reference already in this codebase).
    const heatmap = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const v of reelViews) {
      const istMs = new Date(v.createdAt).getTime() + 5.5 * 60 * 60 * 1000;
      const istDate = new Date(istMs);
      heatmap[istDate.getUTCDay()][istDate.getUTCHours()] += 1;
    }

    // Reach — unique reel viewers, split into followers vs non-followers of
    // the account at the time of this request (not a historical snapshot).
    const distinctViewerIds = [...new Set(reelViews.map((v) => String(v.user_id)))];
    const followerIdsAmongViewers = distinctViewerIds.length
      ? await Follow.find(
        { followed_id: userId, follower_id: { $in: distinctViewerIds } },
        { follower_id: 1 }
      ).lean()
      : [];
    const followerViewerCount = followerIdsAmongViewers.length;
    const reach = {
      total: distinctViewerIds.length,
      followers: followerViewerCount,
      non_followers: distinctViewerIds.length - followerViewerCount,
    };

    // Top territories — by unique reel viewer, not raw view count.
    const locationToViewers = new Map();
    for (const v of reelViews) {
      const loc = v.location || 'Unknown';
      if (!locationToViewers.has(loc)) locationToViewers.set(loc, new Set());
      locationToViewers.get(loc).add(String(v.user_id));
    }
    const topTerritories = [...locationToViewers.entries()]
      .map(([location, viewerSet]) => ({ location, viewers: viewerSet.size }))
      .sort((a, b) => b.viewers - a.viewers)
      .slice(0, 5);

    return res.json({
      totals: {
        ...totals,
        followers: owner.followers_count || 0,
        following: owner.following_count || 0,
      },
      top_posts: topPosts,
      recent_content: recentContent,
      total_content_count: posts.length,
      follower_growth: followerGrowth,
      reel_viewer_reach: reach,
      top_territories: topTerritories,
      posting_time_heatmap: heatmap, // [dayOfWeek 0-6 (Sun-Sat)][hourOfDay 0-23] = view count, IST
    });
  } catch (error) {
    console.error('[User] getUserInsights error:', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Content-performance summary across posts/reels/promote reels/
//          stories published in a date window, with a same-length prior
//          window for comparison. All numbers are the real counters already
//          stored on each document (or, for watch time and story views,
//          aggregated from the per-view PostView/StoryView logs) — scoped by
//          each item's publish date, since that's the only timestamp this
//          app tracks consistently across content types.
// @route   GET /api/users/:id/content-performance?days=28
exports.getUserContentPerformance = async (req, res) => {
  try {
    const userId = req.params.id;
    if (!mongoose.Types.ObjectId.isValid(userId)) {
      return res.status(400).json({ message: 'Invalid user id' });
    }
    if (!req.userId || String(req.userId) !== String(userId)) {
      return res.status(403).json({ message: 'Not authorized to view this account’s insights' });
    }

    const days = Math.min(90, Math.max(7, parseInt(req.query.days, 10) || 28));
    const periodEnd = new Date();
    const periodStart = new Date(periodEnd); periodStart.setDate(periodStart.getDate() - days);
    const prevEnd = periodStart;
    const prevStart = new Date(periodStart); prevStart.setDate(prevStart.getDate() - days);

    const userObjectId = new mongoose.Types.ObjectId(userId);
    const sumField = (list, field) => list.reduce((sum, item) => sum + (item[field] || 0), 0);
    const buildBucket = (plays, likes, comments, saves, watchTimeMs, contentCount) => ({
      content_count: contentCount,
      plays,
      watch_time_ms: watchTimeMs,
      likes,
      comments,
      saves,
      engagement_rate: plays > 0 ? Math.round(((likes + comments + saves) / plays) * 1000) / 10 : 0,
    });

    const computeWindow = async (from, to) => {
      const [posts, promoteReels, storyItems] = await Promise.all([
        Post.find({ user_id: userObjectId, isDeleted: { $ne: true }, createdAt: { $gte: from, $lt: to } })
          .select('type likes_count comments_count views_count').lean(),
        PromoteReel.find({ user_id: userObjectId, isDeleted: { $ne: true }, createdAt: { $gte: from, $lt: to } })
          .select('likes_count comments_count views_count').lean(),
        StoryItem.find({ user_id: userObjectId, isDeleted: { $ne: true }, createdAt: { $gte: from, $lt: to } })
          .select('likes_count').lean(),
      ]);

      const reelPosts  = posts.filter((p) => p.type === 'reel');
      const photoPosts = posts.filter((p) => p.type !== 'reel');
      const reelIds       = reelPosts.map((p) => p._id);
      const photoIds      = photoPosts.map((p) => p._id);
      const storyItemIds  = storyItems.map((s) => s._id);

      const [reelWatch, reelSaves, photoSaves, storyViewCount] = await Promise.all([
        reelIds.length
          ? PostView.aggregate([
              { $match: { post_id: { $in: reelIds } } },
              { $group: { _id: null, total: { $sum: { $ifNull: ['$watchTimeMs', 0] } } } },
            ])
          : [],
        reelIds.length ? SavedPost.countDocuments({ post_id: { $in: reelIds } }) : 0,
        photoIds.length ? SavedPost.countDocuments({ post_id: { $in: photoIds } }) : 0,
        storyItemIds.length ? StoryView.countDocuments({ story_item_id: { $in: storyItemIds } }) : 0,
      ]);
      const reelWatchTimeMs = reelWatch[0]?.total || 0;

      const reel = buildBucket(
        sumField(reelPosts, 'views_count'), sumField(reelPosts, 'likes_count'), sumField(reelPosts, 'comments_count'),
        reelSaves, reelWatchTimeMs, reelPosts.length,
      );
      const post = buildBucket(
        sumField(photoPosts, 'views_count'), sumField(photoPosts, 'likes_count'), sumField(photoPosts, 'comments_count'),
        photoSaves, 0, photoPosts.length,
      );
      // Promote reels (sponsored/product-tagged reels) fold into the "all
      // content" total — they keep their own cumulative counters since
      // there's no per-view watch-time log for them yet.
      const promotePlays    = sumField(promoteReels, 'views_count');
      const promoteLikes    = sumField(promoteReels, 'likes_count');
      const promoteComments = sumField(promoteReels, 'comments_count');
      const story = buildBucket(storyViewCount, sumField(storyItems, 'likes_count'), 0, 0, 0, storyItems.length);
      const all = buildBucket(
        reel.plays + post.plays + promotePlays,
        reel.likes + post.likes + promoteLikes,
        reel.comments + post.comments + promoteComments,
        reel.saves + post.saves,
        reel.watch_time_ms,
        reel.content_count + post.content_count + promoteReels.length,
      );

      return { all, reel, post, story };
    };

    const [current, previous] = await Promise.all([
      computeWindow(periodStart, periodEnd),
      computeWindow(prevStart, prevEnd),
    ]);

    return res.json({
      period: { days, from: periodStart.toISOString(), to: periodEnd.toISOString() },
      previous_period: { from: prevStart.toISOString(), to: prevEnd.toISOString() },
      current,
      previous,
    });
  } catch (error) {
    console.error('[User] getUserContentPerformance error:', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    List user profiles (basic info)
// @route   GET /api/users
// @access  Private
exports.listUsersProfiles = async (req, res) => {
  try {
    const baseUrl = `${req.protocol}://${req.get('host')}`;
    const users = await User.find({})
      .select('_id username full_name email avatar_url phone role gender location followers_count following_count isPrivate ad_interests is_active ban_type ban_until createdAt updatedAt')  // include email for admin dashboard user list
      .sort({ createdAt: -1 })
      .lean();
    const ids = users.map(u => u._id);
    const vendors = await Vendor.find({ user_id: { $in: ids } }).select('user_id validated _id').lean();
    const vmap = new Map(vendors.map(v => [v.user_id.toString(), v]));
    const results = [];
    for (const u of users) {
      u.gender   = (u.gender   !== undefined && u.gender   !== null) ? String(u.gender)   : '';
      u.location = (u.location !== undefined && u.location !== null) ? String(u.location) : '';
      u.isPrivate = u.isPrivate ?? false;   // ← ADDED
      u.ad_interests = Array.isArray(u.ad_interests) ? u.ad_interests : [];
      const vendor = vmap.get(u._id.toString());
      u.validated = vendor ? !!vendor.validated : false;
      if (vendor) {
        u.vendor_id = vendor._id;
      }
      const posts = await Post.find({ user_id: u._id })
        .sort({ createdAt: -1 })
        .populate('user_id', 'username full_name avatar_url followers_count following_count gender location');
      const enrichedPosts = posts.map(p => {
        const tp = transformPost(p, baseUrl);
        return {
          ...tp,
          comments: tp.latest_comments || []
        };
      });
      const summary = {
        posts_count: enrichedPosts.length,
        reels_count: enrichedPosts.filter(p => p.type === 'reel').length,
        likes_count_total: enrichedPosts.reduce((acc, p) => acc + (p.likes_count || 0), 0),
        comments_count_total: enrichedPosts.reduce((acc, p) => acc + (p.comments_count || 0), 0),
        views_count_total: enrichedPosts.reduce((acc, p) => acc + (p.views_count || 0), 0),
        unique_views_count_total: enrichedPosts.reduce((acc, p) => acc + (p.unique_views_count || 0), 0),
        completed_views_count_total: enrichedPosts.reduce((acc, p) => acc + (p.completed_views_count || 0), 0)
      };
      results.push({
        user: u,
        summary,
        posts: enrichedPosts
      });
    }
    res.json(results);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Lightweight user list/search for tagging people — no PII, no posts.
//          Safe for any logged-in user (member/vendor), unlike listUsersProfiles
//          above which is the admin-only full dashboard listing.
// @route   GET /api/users/tag-list?q=&limit=
// @access  Private
exports.listTagCandidates = async (req, res) => {
  try {
    const q = String(req.query.q || '').trim();
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 30, 1), 50);

    const filter = { isDeleted: { $ne: true }, is_active: { $ne: false } };
    if (q) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ username: regex }, { full_name: regex }];
    }

    const users = await User.find(filter)
      .select('_id username full_name avatar_url')
      .sort({ username: 1 })
      .limit(limit)
      .lean();

    return res.json({ success: true, data: users });
  } catch (error) {
    console.error('[User] listTagCandidates error:', error.message);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

exports.updateUser = async (req, res) => {
  try {
    const userId = req.params.id;

    if (req.user.id !== userId && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update this profile' });
    }

    const {
      full_name, bio, avatar_url, phone, username, age,
      gender, location, address, twoFA,
      website, date_of_birth, interests,
    } = req.body;

    const ALLOWED_GENDERS = ['male', 'female', 'third_gender', 'prefer_not_to_say'];

    const normalizeAddress = (raw = {}) => {
      const obj = raw && typeof raw === 'object' ? raw : {};
      const toStr = (v) => (v === undefined || v === null) ? '' : String(v);
      return {
        address_line1: toStr(obj.address_line1 ?? obj.addressLine1 ?? obj.address_line_1 ?? obj.addressLine_1 ?? obj.street),
        address_line2: toStr(obj.address_line2 ?? obj.addressLine2 ?? obj.address_line_2 ?? obj.addressLine_2),
        pincode: toStr(obj.pincode ?? obj.pin_code ?? obj.pinCode ?? obj.zip ?? obj.zipcode),
        city: toStr(obj.city),
        state: toStr(obj.state),
        country: toStr(obj.country)
      };
    };

    const updateFields = {};
    if (full_name  !== undefined) updateFields.full_name  = full_name;
    if (bio        !== undefined) updateFields.bio        = bio;
    if (avatar_url !== undefined) updateFields.avatar_url = avatar_url;
    if (username   !== undefined) updateFields.username   = username;

    if (phone !== undefined) {
      updateFields.phone = phone;
      // Changing the number invalidates verification on the old one —
      // otherwise sendPhoneOtp sees the stale flag and refuses to send an
      // OTP for the new (actually unverified) number.
      const currentUser = await User.findById(userId).select('phone').lean();
      if (currentUser && String(currentUser.phone || '') !== String(phone || '')) {
        updateFields.is_phone_verified = false;
      }
    }
    if (website    !== undefined) updateFields.website    = String(website).trim();
    if (typeof age      !== 'undefined') updateFields.age      = age;
    if (typeof location !== 'undefined') updateFields.location = location;
    if (typeof address  !== 'undefined') updateFields.address  = normalizeAddress(address);

    if (typeof gender !== 'undefined') {
      if (gender !== '' && !ALLOWED_GENDERS.includes(gender)) {
        return res.status(400).json({ message: `gender must be one of: ${ALLOWED_GENDERS.join(', ')}` });
      }
      updateFields.gender = gender;
    }

    if (date_of_birth !== undefined) {
      const dob = new Date(date_of_birth);
      if (isNaN(dob.getTime())) {
        return res.status(400).json({ message: 'Invalid date_of_birth format (use YYYY-MM-DD)' });
      }
      updateFields.date_of_birth = dob;
    }

    if (interests !== undefined) {
      if (!Array.isArray(interests)) {
        return res.status(400).json({ message: 'interests must be an array' });
      }
      updateFields.ad_interests = interests.map(String);
    }

    if (typeof twoFA !== 'undefined' && typeof twoFA === 'object') {
      if (typeof twoFA.enabled === 'boolean') {
        updateFields['twoFA.enabled'] = twoFA.enabled;
      }
      if (twoFA.method && ['email', 'sms', 'whatsapp'].includes(twoFA.method)) {
        updateFields['twoFA.method'] = twoFA.method;
      }
    }

    const user = await User.findByIdAndUpdate(
      userId,
      { $set: updateFields },
      { new: true, runValidators: true }
    ).select('-password');

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json(user);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

exports.updateUserStatus = async (req, res) => {
  try {
    const userId = req.params.id;
    const { is_active, admin_user_id, ban_type } = req.body;
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to update status' });
    }
    if (!admin_user_id) {
      return res.status(400).json({ message: 'admin_user_id is required' });
    }
    if (req.user._id.toString() !== admin_user_id.toString()) {
      return res.status(403).json({ message: 'Admin user mismatch' });
    }
    if (typeof is_active !== 'boolean') {
      return res.status(400).json({ message: 'is_active must be boolean' });
    }
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    if (user.role === 'admin' && is_active === false) {
      return res.status(400).json({ message: 'Admin must remain active' });
    }
    if (is_active === true) {
      user.is_active = true;
      user.ban_type = 'none';
      user.ban_until = null;
      user.ban_reason = '';
      user.banned_by = null;
      user.banned_at = null;
    } else {
      const requestedBanType = String(ban_type || 'temporary').toLowerCase();
      if (!['temporary', 'permanent'].includes(requestedBanType)) {
        return res.status(400).json({ message: 'ban_type must be temporary or permanent when banning a user' });
      }
      user.is_active = false;
      user.ban_type = requestedBanType;
      user.ban_until = requestedBanType === 'temporary'
        ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
        : null;
      user.ban_reason = requestedBanType === 'temporary'
        ? 'Banned for 30 days by admin'
        : 'Permanently banned by admin';
      user.banned_by = req.user._id;
      user.banned_at = new Date();
    }
    await user.save();
    res.json({
      id: user._id,
      is_active: user.is_active,
      ban_type: user.ban_type,
      ban_until: user.ban_until,
      ban_reason: user.ban_reason,
      banned_by: user.banned_by,
      banned_at: user.banned_at,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Change role between member and influencer — a user can change their
//          own role, or an admin can change anyone's.
// @route   PATCH /api/users/:id/role
// @access  Private (self or admin)
exports.updateUserRole = async (req, res) => {
  try {
    const { id } = req.params;
    const { role } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const isSelf = String(req.userId) === String(id);
    const isAdmin = req.user?.role === 'admin';
    if (!isSelf && !isAdmin) {
      return res.status(403).json({ message: 'Not authorized to change this user\'s role' });
    }

    // Restricted to this transition only — promoting to admin/sales/vendor happens
    // through their own dedicated flows, not this generic endpoint.
    if (!['member', 'influencer'].includes(role)) {
      return res.status(400).json({ message: "role must be 'member' or 'influencer'" });
    }

    const user = await User.findById(id);
    if (!user) return res.status(404).json({ message: 'User not found' });

    if (!['member', 'influencer'].includes(user.role)) {
      return res.status(400).json({ message: `Cannot change role for a ${user.role} account via this endpoint` });
    }

    // When (re-)confirming influencer status, the core storefront details are required.
    // service_areas / languages / store_type / trust_badges are optional here — they
    // can also be filled in later via PATCH /api/users/me/store-profile.
    if (role === 'influencer') {
      const {
        business_type, store_name, store_description, products_type, service_type,
        service_areas, languages, store_type, trust_badges,
      } = req.body;

      if (!business_type || !String(business_type).trim()) {
        return res.status(400).json({ message: 'business_type is required' });
      }
      if (!store_name || !String(store_name).trim()) {
        return res.status(400).json({ message: 'store_name is required' });
      }
      if (!store_description || !String(store_description).trim()) {
        return res.status(400).json({ message: 'store_description is required' });
      }
      if (!Array.isArray(products_type) || products_type.length === 0) {
        return res.status(400).json({ message: 'products_type must be a non-empty array' });
      }
      if (!Array.isArray(service_type) || service_type.length === 0) {
        return res.status(400).json({ message: 'service_type must be a non-empty array' });
      }
      if (service_areas !== undefined && !Array.isArray(service_areas)) {
        return res.status(400).json({ message: 'service_areas must be an array' });
      }
      if (languages !== undefined && !Array.isArray(languages)) {
        return res.status(400).json({ message: 'languages must be an array' });
      }
      if (trust_badges !== undefined && !Array.isArray(trust_badges)) {
        return res.status(400).json({ message: 'trust_badges must be an array' });
      }

      user.influencer_profile = {
        business_type: String(business_type).trim(),
        store_name: String(store_name).trim(),
        store_description: String(store_description).trim(),
        products_type: products_type.map(String),
        service_type: service_type.map(String),
        service_areas: (service_areas || user.influencer_profile?.service_areas || []).map(String),
        languages: (languages || user.influencer_profile?.languages || []).map(String),
        store_type: store_type ? String(store_type).trim() : (user.influencer_profile?.store_type || 'Personal Store'),
        trust_badges: (trust_badges || user.influencer_profile?.trust_badges || []).map(String),
      };
    }

    user.role = role;
    await user.save();

    return res.json({ success: true, id: user._id, role: user.role, influencer_profile: user.influencer_profile });
  } catch (error) {
    console.error('[updateUserRole]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Influencer — update their own store profile fields at any time
//          (not just when switching roles)
// @route   PATCH /api/users/me/store-profile
// @access  Private (influencer only, self)
exports.updateStoreProfile = async (req, res) => {
  try {
    if (req.user.role !== 'influencer') {
      return res.status(403).json({ message: 'Only influencers have a store profile' });
    }

    const {
      business_type, store_name, store_description, products_type, service_type,
      service_areas, languages, store_type, trust_badges,
    } = req.body;

    const arrayFields = { products_type, service_type, service_areas, languages, trust_badges };
    for (const [key, value] of Object.entries(arrayFields)) {
      if (value !== undefined && !Array.isArray(value)) {
        return res.status(400).json({ message: `${key} must be an array` });
      }
    }

    const current = req.user.influencer_profile || {};
    const updated = {
      business_type: business_type !== undefined ? String(business_type).trim() : current.business_type,
      store_name: store_name !== undefined ? String(store_name).trim() : current.store_name,
      store_description: store_description !== undefined ? String(store_description).trim() : current.store_description,
      products_type: products_type !== undefined ? products_type.map(String) : current.products_type,
      service_type: service_type !== undefined ? service_type.map(String) : current.service_type,
      service_areas: service_areas !== undefined ? service_areas.map(String) : current.service_areas,
      languages: languages !== undefined ? languages.map(String) : current.languages,
      store_type: store_type !== undefined ? String(store_type).trim() : current.store_type,
      trust_badges: trust_badges !== undefined ? trust_badges.map(String) : current.trust_badges,
    };

    const user = await User.findByIdAndUpdate(
      req.userId,
      { $set: { influencer_profile: updated } },
      { new: true, runValidators: true }
    ).select('influencer_profile');

    return res.json({ success: true, store: user.influencer_profile, influencer_profile: user.influencer_profile });
  } catch (error) {
    console.error('[updateStoreProfile]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Admin — suspend or restore an influencer's selling privileges
//          (they keep normal app access as a member; they just can't
//          create/edit products or services while suspended)
// @route   PATCH /api/users/:id/suspend-influencer
// @access  Private (admin only)
exports.suspendInfluencer = async (req, res) => {
  try {
    const { id } = req.params;
    const { suspended, reason } = req.body;

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }
    if (typeof suspended !== 'boolean') {
      return res.status(400).json({ message: 'suspended must be true or false' });
    }

    const user = await User.findOne({ _id: id, role: 'influencer' });
    if (!user) return res.status(404).json({ message: 'Influencer not found' });

    user.influencer_profile = user.influencer_profile || {};
    user.influencer_profile.is_suspended = suspended;
    user.influencer_profile.suspension_reason = suspended ? (reason || '') : '';
    user.influencer_profile.suspended_at = suspended ? new Date() : null;
    user.influencer_profile.suspended_by = suspended ? req.userId : null;
    await user.save();

    return res.json({
      success: true,
      id: user._id,
      is_suspended: user.influencer_profile.is_suspended,
      suspension_reason: user.influencer_profile.suspension_reason,
    });
  } catch (error) {
    console.error('[suspendInfluencer]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Public storefront view — profile info + listing counts + follow state
// @route   GET /api/users/:id/store-profile
// @access  Public (follow state included only if the viewer is authenticated)
exports.getStoreProfile = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid user ID' });
    }

    const user = await User.findOne({ _id: id, role: 'influencer', isDeleted: false })
      .select('username full_name avatar_url bio followers_count following_count influencer_profile createdAt')
      .lean();
    if (!user) return res.status(404).json({ message: 'Influencer store not found' });

    const [productCount, serviceCount, isFollowing] = await Promise.all([
      InfluencerProduct.countDocuments({ user_id: id, status: 'active', isDeleted: false }),
      InfluencerService.countDocuments({ user_id: id, status: 'active', visible_to_customers: true, isDeleted: false }),
      req.userId ? Follow.exists({ follower_id: req.userId, followed_id: id }) : Promise.resolve(false),
    ]);

    return res.json({
      success: true,
      store: {
        user_id: user._id,
        username: user.username,
        full_name: user.full_name,
        avatar_url: user.avatar_url,
        store_name: user.influencer_profile?.store_name || `${user.full_name || user.username}'s Store`,
        store_type: user.influencer_profile?.store_type || 'Personal Store',
        business_type: user.influencer_profile?.business_type || '',
        about: user.influencer_profile?.store_description || user.bio || '',
        products_type: user.influencer_profile?.products_type || [],
        service_type: user.influencer_profile?.service_type || [],
        service_areas: user.influencer_profile?.service_areas || [],
        languages: user.influencer_profile?.languages || [],
        trust_badges: user.influencer_profile?.trust_badges || [],
        followers_count: user.followers_count || 0,
        following_count: user.following_count || 0,
        is_following: !!isFollowing,
        product_count: productCount,
        service_count: serviceCount,
        member_since: user.createdAt,
      },
    });
  } catch (error) {
    console.error('[getStoreProfile]', error);
    return res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Delete user
// @route   DELETE /api/users/:id
// @access  Private
exports.deleteUser = async (req, res) => {
  try {
    const userId = req.params.id;

    if (req.userId.toString() !== userId.toString() && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to delete this profile' });
    }

    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    await Post.deleteMany({ user_id: userId });
    await User.findByIdAndDelete(userId);

    res.json({ message: 'User and all associated data deleted successfully' });

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Server error' });
  }
};

// ─── Ad Interest Categories ────────────────────────────────────────────────
const AD_CATEGORIES = require('../data/adCategories');

// @desc    Get ad interest categories for a user profile (by user ID)
// @route   GET /api/users/:id/interests
// @access  Public
exports.getUserInterests = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select('ad_interests username full_name avatar_url');
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }
    res.json({
      user_id: user._id,
      username: user.username,
      full_name: user.full_name,
      avatar_url: user.avatar_url,
      ad_interests: user.ad_interests || [],
      available_categories: AD_CATEGORIES,
    });
  } catch (error) {
    console.error('[User] getUserInterests error:', error);
    if (error.kind === 'ObjectId') {
      return res.status(404).json({ message: 'User not found' });
    }
    res.status(500).json({ message: 'Server error' });
  }
};

// @desc    Add / update ad interest categories for the logged-in user
// @route   POST /api/users/:id/interests
// @access  Private (logged-in user can only update their own interests)
// Body: { interests: ["Electronics", "Gaming"] }   — replaces the full list
// Body: { add: ["Electronics"] }                   — appends without duplicates
// Body: { remove: ["Electronics"] }                — removes listed items
exports.updateUserInterests = async (req, res) => {
  try {
    const targetId = req.params.id;

    // Only the authenticated user themselves may update their own interests
    if (req.userId.toString() !== targetId.toString()) {
      return res.status(403).json({ message: 'Not authorized to update interests for this user' });
    }

    const user = await User.findById(targetId);
    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    const { interests, add, remove } = req.body;

    // Validate all incoming categories against the master list
    const validate = (arr) => {
      if (!Array.isArray(arr)) return [];
      const invalid = arr.filter(c => !AD_CATEGORIES.includes(c));
      if (invalid.length) {
        throw Object.assign(new Error(`Invalid categories: ${invalid.join(', ')}`), { status: 400 });
      }
      return arr;
    };

    let current = Array.isArray(user.ad_interests) ? [...user.ad_interests] : [];

    if (Array.isArray(interests)) {
      // Full replace
      validate(interests);
      current = [...new Set(interests)];
    } else {
      if (add) {
        validate(add);
        current = [...new Set([...current, ...add])];
      }
      if (remove) {
        validate(remove);
        const removeSet = new Set(remove);
        current = current.filter(c => !removeSet.has(c));
      }
    }

    user.ad_interests = current;
    await user.save();

    res.json({
      message: 'Interests updated successfully',
      user_id: user._id,
      ad_interests: user.ad_interests,
      available_categories: AD_CATEGORIES,
    });
  } catch (error) {
    console.error('[User] updateUserInterests error:', error);
    if (error.status === 400) {
      return res.status(400).json({ message: error.message, available_categories: AD_CATEGORIES });
    }
    if (error.kind === 'ObjectId') {
      return res.status(404).json({ message: 'User not found' });
    }
    res.status(500).json({ message: 'Server error' });
  }
};

const toUploadsUrl = (baseUrl, value) => {
  if (!value) return null;
  const normalized = String(value).trim();
  if (!normalized) return null;

  const cloudfront = (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL)
    ? (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL).replace(/\/+$/, '')
    : null;

  if (/^https?:\/\//i.test(normalized)) {
    if (cloudfront && normalized.includes('api.bebsmart.in/uploads/')) {
      return normalized.replace(/https?:\/\/api\.bebsmart\.in\/uploads\//, `${cloudfront}/uploads/`);
    }
    return normalized;
  }

  const clean = normalized.replace(/^\/+/, '');
  const key = clean.startsWith('uploads/') ? clean : `uploads/${clean}`;
  if (cloudfront) return `${cloudfront}/${key}`;
  return `${baseUrl}/${key}`;
};

const withMediaUrls = (item, baseUrl) => {
  const obj = item.toObject ? item.toObject() : item;
  if (Array.isArray(obj.media)) {
    obj.media = obj.media.map((m) => {
      const updated = {
        ...m,
        fileUrl: toUploadsUrl(baseUrl, m?.fileName),
        url: m?.url ? toUploadsUrl(baseUrl, m.url) : m?.url
      };
      if (Array.isArray(m.thumbnails)) {
        updated.thumbnails = m.thumbnails.map((t) => ({
          ...t,
          fileUrl: toUploadsUrl(baseUrl, t?.fileName || t?.fileUrl)
        }));
      } else if (m.thumbnail && m.thumbnail.fileName) {
        updated.thumbnail = {
          ...m.thumbnail,
          fileUrl: toUploadsUrl(baseUrl, m.thumbnail.fileName)
        };
      }
      return updated;
    });
  }
  return obj;
};

exports.adminPatchUser = async (req, res) => {
  try {
    if (!req.user || req.user.role !== 'admin') {
      return res.status(403).json({ success: false, message: 'Admin access required' });
    }

    const allowed = ['is_active', 'role', 'email', 'username', 'full_name', 'phone', 'ban_type', 'ban_until', 'ban_reason', 'banned_by', 'banned_at'];
    const updates = {};
    allowed.forEach((field) => {
      if (Object.prototype.hasOwnProperty.call(req.body, field)) {
        updates[field] = req.body[field];
      }
    });

    if (Object.prototype.hasOwnProperty.call(updates, 'is_active')) {
      if (updates.is_active === true) {
        updates.ban_type = 'none';
        updates.ban_until = null;
        updates.ban_reason = '';
        updates.banned_by = null;
        updates.banned_at = null;
      } else if (updates.is_active === false) {
        const requestedBanType = String(req.body?.ban_type || 'temporary').toLowerCase();
        if (!['temporary', 'permanent'].includes(requestedBanType)) {
          return res.status(400).json({ success: false, message: 'ban_type must be temporary or permanent when banning a user' });
        }
        updates.ban_type = requestedBanType;
        updates.ban_until = requestedBanType === 'temporary'
          ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
          : null;
        updates.ban_reason = req.body?.ban_reason
          || (requestedBanType === 'temporary' ? 'Banned for 30 days by admin' : 'Permanently banned by admin');
        updates.banned_by = req.user._id;
        updates.banned_at = new Date();
      }
    }

    const updatedUser = await User.findByIdAndUpdate(
      req.params.id,
      { $set: updates },
      { new: true, runValidators: true }
    ).select('-password');

    if (!updatedUser) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    return res.json({ success: true, data: updatedUser });
  } catch (error) {
    console.error('[User] adminPatchUser error:', error);
    return res.status(500).json({ success: false, message: 'Server error', error: error.message });
  }
};

// @desc    Check if email is already registered
// @route   POST /api/users/check/email
// @access  Public
exports.checkEmail = async (req, res) => {
  try {
    const { email } = req.body;
    if (!email || typeof email !== 'string' || !email.trim()) {
      return res.status(400).json({ available: false, message: 'email is required' });
    }
    const exists = await User.exists({ email: email.trim().toLowerCase() });
    if (exists) {
      return res.status(409).json({ available: false, message: 'Email is already registered' });
    }
    return res.json({ available: true, message: 'Email is available' });
  } catch (error) {
    console.error('[User] checkEmail error:', error);
    return res.status(500).json({ available: false, message: 'Server error' });
  }
};

// @desc    Check if username is already taken
// @route   POST /api/users/check/username
// @access  Public
exports.checkUsername = async (req, res) => {
  try {
    const { username } = req.body;
    if (!username || typeof username !== 'string' || !username.trim()) {
      return res.status(400).json({ available: false, message: 'username is required' });
    }
    const exists = await User.exists({ username: username.trim() });
    if (exists) {
      return res.status(409).json({ available: false, message: 'Username is already taken' });
    }
    return res.json({ available: true, message: 'Username is available' });
  } catch (error) {
    console.error('[User] checkUsername error:', error);
    return res.status(500).json({ available: false, message: 'Server error' });
  }
};

// @desc    Check if phone number is already registered
// @route   POST /api/users/check/phone
// @access  Public
exports.checkPhone = async (req, res) => {
  try {
    const { phone } = req.body;
    if (!phone || typeof phone !== 'string' || !phone.trim()) {
      return res.status(400).json({ available: false, message: 'phone is required' });
    }
    const exists = await User.exists({ phone: phone.trim() });
    if (exists) {
      return res.status(409).json({ available: false, message: 'Phone number is already registered' });
    }
    return res.json({ available: true, message: 'Phone number is available' });
  } catch (error) {
    console.error('[User] checkPhone error:', error);
    return res.status(500).json({ available: false, message: 'Server error' });
  }
};

// @desc    Get own profile (authenticated)
// @route   GET /api/users/me
// @access  Private
exports.getMe = async (req, res) => {
  try {
    const userId = req.userId;
    const user = await User.findById(userId).select('-password');
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const vendor = await Vendor.findOne({ user_id: userId }).select('validated _id').lean();
    const obj = user.toObject();

    obj.location = { name: obj.location?.name || '', lat: obj.location?.lat ?? null, lng: obj.location?.lng ?? null };
    obj.gender   = obj.gender   || '';
    obj.website  = obj.website  || '';
    obj.bio      = obj.bio      || '';
    obj.isPrivate         = obj.isPrivate         ?? false;
    obj.is_email_verified = obj.is_email_verified ?? false;
    obj.is_phone_verified = obj.is_phone_verified ?? false;
    obj.date_of_birth     = obj.date_of_birth     || null;
    obj.ad_interests      = Array.isArray(obj.ad_interests) ? obj.ad_interests : [];
    obj.validated         = vendor ? !!vendor.validated : false;
    if (vendor) obj.vendor_id = vendor._id;

    return res.json({ success: true, data: obj });
  } catch (error) {
    console.error('[User] getMe error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};

// @desc    Update own location
// @route   PATCH /api/users/location
// @access  Private
exports.updateLocation = async (req, res) => {
  try {
    const userId = req.userId;
    const { name, lat, lng } = req.body;

    if (!name || typeof name !== 'string' || !name.trim()) {
      return res.status(400).json({ success: false, message: 'name is required' });
    }
    if (lat === undefined || lng === undefined) {
      return res.status(400).json({ success: false, message: 'lat and lng are required' });
    }
    if (typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ success: false, message: 'lat and lng must be numbers' });
    }

    const location = { name: name.trim(), lat, lng };
    await User.findByIdAndUpdate(userId, { $set: { location } });

    return res.json({ success: true, location });
  } catch (error) {
    console.error('[User] updateLocation error:', error);
    return res.status(500).json({ success: false, message: 'Server error' });
  }
};
