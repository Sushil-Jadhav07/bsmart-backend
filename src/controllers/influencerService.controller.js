const mongoose = require('mongoose');
const InfluencerService = require('../models/InfluencerService');

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const DATE_OVERRIDE_REASONS = ['unavailable', 'fully_booked', 'on_leave', 'custom'];

// ─── URL Helper (R2-first, CloudFront fallback) ──────────────────────────────
const resolveMediaUrl = (fileName, fileUrl, baseUrl) => {
  const cloudfront = (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL)
    ? (process.env.R2_PUBLIC_BASE_URL || process.env.CLOUDFRONT_BASE_URL).replace(/\/+$/, '')
    : null;

  if (fileUrl && fileUrl.startsWith('http')) return fileUrl;

  if (fileName) {
    const key = fileName.replace(/^\/+/, '');
    if (cloudfront) return `${cloudfront}/${key.startsWith('uploads/') ? key : `uploads/${key}`}`;
    return `${baseUrl}/${key.startsWith('uploads/') ? key : `uploads/${key}`}`;
  }

  return '';
};

const transformService = (service, baseUrl) => {
  const obj = service.toObject ? service.toObject() : service;
  obj.images = Array.isArray(obj.images)
    ? obj.images.map((img) => ({ ...img, fileUrl: resolveMediaUrl(img.fileName, img.fileUrl, baseUrl) }))
    : [];
  obj.subservices = Array.isArray(obj.subservices)
    ? obj.subservices.map((s) => {
      // Back-compat: services saved before the single `image` field became
      // the `images` array still have data under the old key.
      const images = Array.isArray(s.images) && s.images.length
        ? s.images
        : (s.image ? [s.image] : []);
      return {
        ...s,
        images: images.map((img) => ({ ...img, fileUrl: resolveMediaUrl(img.fileName, img.fileUrl, baseUrl) })),
      };
    })
    : [];
  return obj;
};

// ─── Validation helpers ───────────────────────────────────────────────────────
const REQUIRED_TOP_LEVEL = [
  'name', 'category', 'short_description',
  'price', 'rate_type', 'service_method',
];

const validateServiceBody = (body) => {
  for (const field of REQUIRED_TOP_LEVEL) {
    if (body[field] === undefined || body[field] === null || body[field] === '') {
      return `${field} is required`;
    }
  }

  if (!Array.isArray(body.key_highlights) || body.key_highlights.length === 0) {
    return 'At least one key highlight is required';
  }
  if (body.key_highlights.length > 5) {
    return 'Maximum 5 key highlights allowed';
  }

  if (!['starting_from', 'fixed', 'per_hour', 'per_session'].includes(body.rate_type)) {
    return 'rate_type must be starting_from, fixed, per_hour, or per_session';
  }

  if (!['at_customer_location', 'online', 'at_my_location'].includes(body.service_method)) {
    return 'service_method must be at_customer_location, online, or at_my_location';
  }

  if (!body.service_time || !body.service_time.start || !body.service_time.end) {
    return 'service_time.start and service_time.end are required';
  }
  if (body.service_time.start >= body.service_time.end) {
    return 'service_time.start must be before service_time.end';
  }

  if (!Array.isArray(body.service_area) || body.service_area.length === 0) {
    return 'service_area must be a non-empty array of areas this service covers';
  }

  if (Number(body.price) < 0) {
    return 'price cannot be negative';
  }

  if (body.images !== undefined && !Array.isArray(body.images)) {
    return 'images must be an array';
  }
  for (const img of body.images || []) {
    if (!img.fileName) return 'Each image must have a fileName';
  }

  if (body.subservices !== undefined && !Array.isArray(body.subservices)) {
    return 'subservices must be an array';
  }
  if (body.has_variants && Array.isArray(body.subservices) && body.subservices.length) {
    const names = body.subservices.map((s) => String(s.name || '').trim().toLowerCase()).filter(Boolean);
    if (new Set(names).size !== names.length) {
      return 'Subservice names must be unique';
    }
    for (const s of body.subservices) {
      if (s.description !== undefined && String(s.description).length > 200) {
        return 'Subservice description must be 200 characters or fewer';
      }
      // hours is optional — 0/blank means "not specified", only reject a
      // genuine negative number.
      if (s.hours !== undefined && s.hours !== '' && s.hours !== null && Number(s.hours) < 0) {
        return 'Subservice hours cannot be negative';
      }
      if (s.images !== undefined && !Array.isArray(s.images)) {
        return 'Subservice images must be an array';
      }
      for (const img of s.images || []) {
        if (!img.fileName) return 'Each subservice image must have a fileName';
      }
    }
  }

  if (body.weekly_availability !== undefined) {
    if (typeof body.weekly_availability !== 'object' || Array.isArray(body.weekly_availability)) {
      return 'weekly_availability must be an object keyed by weekday';
    }
    for (const [day, slots] of Object.entries(body.weekly_availability)) {
      if (!WEEKDAYS.includes(day)) {
        return `weekly_availability has an unknown day: ${day}`;
      }
      if (!Array.isArray(slots)) {
        return `weekly_availability.${day} must be an array of {start, end} slots`;
      }
      for (const slot of slots) {
        if (!slot.start || !slot.end) {
          return `weekly_availability.${day} slots require both start and end`;
        }
      }
    }
  }

  if (body.date_overrides !== undefined) {
    if (!Array.isArray(body.date_overrides)) {
      return 'date_overrides must be an array';
    }
    const seenDates = new Set();
    for (const override of body.date_overrides) {
      const parsedDate = new Date(override?.date);
      if (!override?.date || Number.isNaN(parsedDate.getTime())) {
        return 'Each date_overrides entry requires a valid date';
      }
      const dateKey = parsedDate.toISOString().slice(0, 10);
      if (seenDates.has(dateKey)) {
        return `date_overrides has more than one entry for ${dateKey}`;
      }
      seenDates.add(dateKey);

      if (override.slots !== undefined && !Array.isArray(override.slots)) {
        return `date_overrides.${dateKey}.slots must be an array of {start, end} slots`;
      }
      for (const slot of override.slots || []) {
        if (!slot.start || !slot.end) {
          return `date_overrides.${dateKey}.slots require both start and end`;
        }
      }

      if (override.reason !== undefined && !DATE_OVERRIDE_REASONS.includes(override.reason)) {
        return `date_overrides.${dateKey}.reason must be one of ${DATE_OVERRIDE_REASONS.join(', ')}`;
      }
      if (override.reason === 'custom' && !String(override.custom_reason || '').trim()) {
        return `date_overrides.${dateKey} requires custom_reason when reason is custom`;
      }
    }
  }

  return null;
};

const buildServiceData = (body) => {
  const weekly_availability = {};
  for (const day of WEEKDAYS) {
    const slots = body.weekly_availability?.[day];
    weekly_availability[day] = Array.isArray(slots)
      ? slots.map((s) => ({ start: s.start, end: s.end }))
      : [];
  }

  return {
    images: (body.images || []).map((img) => ({ fileName: img.fileName, fileUrl: img.fileUrl || '' })),
    name: String(body.name).trim(),
    category: body.category,
    tags: Array.isArray(body.tags) ? body.tags.filter(Boolean) : [],
    provider: body.provider || '',
    short_description: body.short_description,
    key_highlights: body.key_highlights,

    price: Number(body.price),
    rate_type: body.rate_type,
    duration: body.duration || '',
    has_variants: !!body.has_variants,
    allow_multiple: !!body.allow_multiple,
    // Subservices only mean anything when has_variants is on — force-clear
    // them otherwise, so a seller who fills in subservices and then
    // switches back to a flat price can't end up with a document that has
    // has_variants: false but a populated subservices array (which would
    // show a second, erroneous pricing picker to customers).
    subservices: !body.has_variants ? [] : (body.subservices || []).map((s) => ({
      name: s.name || '',
      description: (s.description || '').slice(0, 200),
      hours: s.hours === '' || s.hours == null ? 0 : Number(s.hours) || 0,
      price: Number(s.price) || 0,
      sqft: Number(s.sqft) || 0,
      allow_multiple: !!s.allow_multiple,
      images: (s.images || []).filter((img) => img?.fileName).map((img) => ({ fileName: img.fileName, fileUrl: img.fileUrl || '' })),
    })),

    service_method: body.service_method,
    service_time: { start: body.service_time.start, end: body.service_time.end },
    service_area: body.service_area.map(String),
    weekly_availability,
    date_overrides: (body.date_overrides || []).map((o) => ({
      date: new Date(o.date),
      slots: (o.slots || []).map((s) => ({ start: s.start, end: s.end })),
      reason: DATE_OVERRIDE_REASONS.includes(o.reason) ? o.reason : 'unavailable',
      custom_reason: o.reason === 'custom' ? String(o.custom_reason || '').trim() : '',
    })),
    visible_to_customers: body.visible_to_customers !== undefined ? !!body.visible_to_customers : true,
    status: ['active', 'inactive', 'draft'].includes(body.status) ? body.status : 'active',
  };
};

// ─── Create a service (influencer only) ──────────────────────────────────────
exports.createService = async (req, res) => {
  try {
    if (req.user.role !== 'influencer') {
      return res.status(403).json({ message: 'Only influencers can create services' });
    }
    if (req.user.influencer_profile?.is_suspended) {
      return res.status(403).json({
        message: 'Your selling privileges are suspended. Reason: ' + (req.user.influencer_profile.suspension_reason || 'Not specified'),
      });
    }

    const validationError = validateServiceBody(req.body);
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    const service = await InfluencerService.create({
      user_id: req.userId,
      ...buildServiceData(req.body),
    });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.status(201).json({ success: true, service: transformService(service, baseUrl) });
  } catch (error) {
    console.error('[createService]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─── Update a service (owner only) ───────────────────────────────────────────
exports.updateService = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid service ID' });
    }

    const service = await InfluencerService.findOne({ _id: id, isDeleted: false }).lean();
    if (!service) return res.status(404).json({ message: 'Service not found' });
    if (String(service.user_id) !== String(req.userId)) {
      return res.status(403).json({ message: 'Not authorized to update this service' });
    }
    if (req.user.influencer_profile?.is_suspended) {
      return res.status(403).json({
        message: 'Your selling privileges are suspended. Reason: ' + (req.user.influencer_profile.suspension_reason || 'Not specified'),
      });
    }

    const allowedFields = [
      'images', 'name', 'category', 'tags', 'provider', 'short_description', 'key_highlights',
      'price', 'rate_type', 'duration', 'has_variants', 'allow_multiple', 'subservices',
      'service_method', 'service_time', 'service_area', 'weekly_availability', 'date_overrides', 'visible_to_customers', 'status',
    ];

    const merged = { ...service, ...req.body };
    const validationError = validateServiceBody(merged);
    if (validationError) {
      return res.status(400).json({ message: validationError });
    }

    const data = buildServiceData(merged);
    const update = {};
    for (const field of allowedFields) update[field] = data[field];

    // Atomic update rather than load-mutate-save — images/subservices are
    // array fields, and Mongoose's optimistic version check on array-field
    // saves throws under concurrent writes (double-click save, two tabs
    // editing the same service, a client retry) — see memory note on
    // Mongoose array-save races.
    const updated = await InfluencerService.findOneAndUpdate(
      { _id: id, isDeleted: false },
      { $set: update },
      { new: true },
    );
    if (!updated) return res.status(404).json({ message: 'Service not found' });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json({ success: true, service: transformService(updated, baseUrl) });
  } catch (error) {
    console.error('[updateService]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─── Delete a service (owner only, soft delete) ──────────────────────────────
exports.deleteService = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid service ID' });
    }

    const service = await InfluencerService.findOne({ _id: id, isDeleted: false }).lean();
    if (!service) return res.status(404).json({ message: 'Service not found' });
    if (String(service.user_id) !== String(req.userId)) {
      return res.status(403).json({ message: 'Not authorized to delete this service' });
    }

    // Atomic update, not load-mutate-save — a soft delete only touches 3
    // scalar fields and shouldn't need (or risk failing on) full-document
    // schema re-validation of unrelated fields on an older document that
    // predates a since-tightened validator, nor the array-field version
    // race load-mutate-save is prone to elsewhere in this file.
    await InfluencerService.updateOne(
      { _id: id, isDeleted: false },
      { $set: { isDeleted: true, deletedBy: req.userId, deletedAt: new Date() } },
    );

    return res.json({ success: true, message: 'Service deleted' });
  } catch (error) {
    console.error('[deleteService]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─── List my own services (influencer) ───────────────────────────────────────
exports.listMyServices = async (req, res) => {
  try {
    const services = await InfluencerService.find({ user_id: req.userId, isDeleted: false })
      .sort({ createdAt: -1 })
      .lean();

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json({
      success: true,
      total: services.length,
      services: services.map((s) => transformService(s, baseUrl)),
    });
  } catch (error) {
    console.error('[listMyServices]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─── Public marketplace feed (members explore) ───────────────────────────────
exports.listServices = async (req, res) => {
  try {
    const { category, q, seller, page = 1, limit = 20 } = req.query;

    const query = { visible_to_customers: true, status: 'active', isDeleted: false };
    if (category) query.category = category;
    if (seller && mongoose.Types.ObjectId.isValid(seller)) query.user_id = seller;
    if (q && String(q).trim()) {
      const regex = new RegExp(String(q).trim(), 'i');
      query.$or = [
        { name: regex },
        { short_description: regex },
        { category: regex },
        { provider: regex },
        { key_highlights: regex },
      ];
    }

    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(50, Math.max(1, parseInt(limit) || 20));

    const [total, services] = await Promise.all([
      InfluencerService.countDocuments(query),
      InfluencerService.find(query)
        .populate('user_id', 'username full_name avatar_url')
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
    ]);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json({
      success: true,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
      services: services.map((s) => transformService(s, baseUrl)),
    });
  } catch (error) {
    console.error('[listServices]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─── Admin: list every service, any status, any seller ──────────────────────
exports.adminListAllServices = async (req, res) => {
  try {
    const { seller, status, category, q, page = 1, limit = 20 } = req.query;

    const query = { isDeleted: false };
    if (seller && mongoose.Types.ObjectId.isValid(seller)) query.user_id = seller;
    if (status && ['active', 'inactive', 'draft'].includes(status)) query.status = status;
    if (category) query.category = category;
    if (q && String(q).trim()) {
      const regex = new RegExp(String(q).trim(), 'i');
      query.$or = [
        { name: regex },
        { short_description: regex },
        { category: regex },
        { provider: regex },
      ];
    }

    const pageNum = Math.max(1, parseInt(page) || 1);
    const limitNum = Math.min(100, Math.max(1, parseInt(limit) || 20));

    const [total, services] = await Promise.all([
      InfluencerService.countDocuments(query),
      InfluencerService.find(query)
        .populate('user_id', 'username full_name avatar_url influencer_profile.store_name influencer_profile.is_suspended')
        .sort({ createdAt: -1 })
        .skip((pageNum - 1) * limitNum)
        .limit(limitNum)
        .lean(),
    ]);

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json({
      success: true,
      total,
      page: pageNum,
      limit: limitNum,
      totalPages: Math.ceil(total / limitNum),
      services: services.map((s) => transformService(s, baseUrl)),
    });
  } catch (error) {
    console.error('[adminListAllServices]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};

// ─── Get a single service by ID ───────────────────────────────────────────────
exports.getServiceById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ message: 'Invalid service ID' });
    }

    const service = await InfluencerService.findOne({ _id: id, isDeleted: false })
      .populate('user_id', 'username full_name avatar_url')
      .lean();
    if (!service) return res.status(404).json({ message: 'Service not found' });

    const baseUrl = `${req.protocol}://${req.get('host')}`;
    return res.json({ success: true, service: transformService(service, baseUrl) });
  } catch (error) {
    console.error('[getServiceById]', error);
    // wrangler tail doesn't surface in-process console output for this
    // Workers+Containers setup — the response body is the only place a
    // production error is actually visible for debugging.
    return res.status(500).json({ message: 'Server error', detail: error.message });
  }
};
