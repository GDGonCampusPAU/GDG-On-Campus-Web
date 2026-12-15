const fs = require('node:fs');
const path = require('node:path');
const { literalSearch } = require('../utils/query');
const Content = require('../models/Content');
const { uniqueSlug } = require('../utils/slug');
const { validateContentInput } = require('../utils/validators');

const TYPES = ['POST', 'ANNOUNCEMENT'];
const STATUSES = ['DRAFT', 'PUBLISHED'];
const PUBLIC_FIELDS = 'slug type title summary coverImageUrl createdAt publishedAt -_id';

const pick = (value, allowed) => {
  const upper = typeof value === 'string' ? value.toUpperCase() : '';
  return allowed.includes(upper) ? upper : undefined;
};

const invalid = (res, errors) => res.status(400).json({ success: false, message: errors.join(' ') });

/**
 * Validates that a URL is http:, https: or a local /uploads/public/... path
 */
const isValidUrlOrPublicPath = (val) => {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/uploads/public/')) {
    return !trimmed.includes('..');
  }
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
};

/**
 * Helper to unlink previous local public uploads on update or delete
 */
const unlinkLocalPublicImage = async (url) => {
  if (!url || typeof url !== 'string') return;
  const match = url.match(/\/uploads\/public\/([^/?#]+)/);
  if (match && match[1]) {
    const filename = path.basename(match[1]);
    if (!filename || filename === '.' || filename === '..') return;
    const uploadBase = process.env.UPLOAD_DIR || path.join(__dirname, '../../uploads');
    const filePath = path.join(uploadBase, 'public', filename);
    try {
      await fs.promises.unlink(filePath);
    } catch (err) {
      if (err.code !== 'ENOENT') {
        // Ignore missing file errors
      }
    }
  }
};

/**
 * Helper to resolve cover image URL from file upload or body
 * (relative path: the public origin differs behind the proxy)
 */
const resolveCoverImageUrl = (req) => {
  if (req.file) return `/uploads/public/${req.file.filename}`;
  return req.body.coverImageUrl || null;
};

const sendPage = async (req, res, filter, { fields = '', sort }) => {
  const page = Math.max(1, parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 10));

  const [items, totalItems] = await Promise.all([
    Content.find(filter).select(fields).sort(sort).skip((page - 1) * limit).limit(limit).lean(),
    Content.countDocuments(filter)
  ]);

  const totalPages = Math.ceil(totalItems / limit) || 1;
  return res.status(200).json({
    success: true,
    data: items,
    pagination: {
      totalItems,
      totalPages,
      currentPage: page,
      limit,
      hasNextPage: page < totalPages,
      hasPrevPage: page > 1
    }
  });
};

/**
 * @desc    Get published posts and announcements with pagination & filtering
 * @route   GET /api/v1/content/public
 * @access  Public
 */
const getPublicContent = async (req, res, next) => {
  try {
    const filter = { status: 'PUBLISHED' };

    const type = pick(req.query.type, TYPES);
    if (type) filter.type = type;

    // Optional keyword search in title & body
    if (req.query.search && typeof req.query.search === 'string') {
      const searchRegex = literalSearch(req.query.search);
      filter.$or = [{ title: searchRegex }, { body: searchRegex }];
    }

    return await sendPage(req, res, filter, { fields: PUBLIC_FIELDS, sort: { publishedAt: -1, createdAt: -1 } });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get a single published item (with body) by slug
 * @route   GET /api/v1/content/public/:slug
 * @access  Public
 */
const getPublicContentBySlug = async (req, res, next) => {
  try {
    const item = await Content.findOne({ slug: req.params.slug, status: 'PUBLISHED' })
      .select(`${PUBLIC_FIELDS} body`)
      .lean();
    if (!item) {
      return res.status(404).json({ success: false, message: 'İçerik bulunamadı.' });
    }
    return res.status(200).json({ success: true, data: item });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Get featured published items for the home slider
 * @route   GET /api/v1/content/featured
 * @access  Public
 */
const getFeaturedContent = async (req, res, next) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(req.query.limit, 10) || 5));

    const featuredItems = await Content.find({ isFeatured: true, status: 'PUBLISHED' })
      .select(PUBLIC_FIELDS)
      .sort({ publishedAt: -1, createdAt: -1 })
      .limit(limit)
      .lean();

    return res.status(200).json({
      success: true,
      count: featuredItems.length,
      data: featuredItems
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    List all content including drafts
 * @route   GET /api/v1/content/admin
 * @access  Private (ORGANIZER, ADMIN)
 */
const getAdminContent = async (req, res, next) => {
  try {
    const filter = {};
    const type = pick(req.query.type, TYPES);
    const status = pick(req.query.status, STATUSES);
    if (type) filter.type = type;
    if (status) filter.status = status;

    return await sendPage(req, res, filter, { sort: { createdAt: -1 } });
  } catch (error) {
    next(error);
  }
};

const validateInput = (input, isUpdate) => {
  const errors = validateContentInput(input, isUpdate);
  if (typeof input.coverImageUrl === 'string' && !isValidUrlOrPublicPath(input.coverImageUrl)) {
    errors.push('Geçersiz coverImageUrl formatı veya protokolü.');
  }
  return errors;
};

/**
 * @desc    Create new post or announcement
 * @route   POST /api/v1/content
 * @access  Private (ORGANIZER, ADMIN)
 */
const createContent = async (req, res, next) => {
  try {
    const input = req.body ?? {};
    const errors = validateInput(input, false);
    if (errors.length > 0) return invalid(res, errors);

    const status = input.status ?? 'DRAFT';
    const newContent = await Content.create({
      title: input.title.trim(),
      slug: await uniqueSlug(Content, input.title, { fallback: 'yazi' }),
      body: input.body,
      summary: input.summary ?? '',
      coverImageUrl: resolveCoverImageUrl(req),
      isFeatured: input.isFeatured === true || input.isFeatured === 'true',
      type: input.type,
      status,
      publishedAt: status === 'PUBLISHED' ? new Date() : null
    });

    return res.status(201).json({
      success: true,
      message: 'İçerik başarıyla oluşturuldu.',
      data: newContent
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Update existing post or announcement
 * @route   PUT /api/v1/content/:id
 * @access  Private (ORGANIZER, ADMIN)
 */
const updateContent = async (req, res, next) => {
  try {
    const { id } = req.params;
    const input = req.body ?? {};
    const errors = validateInput(input, true);
    if (errors.length > 0) return invalid(res, errors);

    const content = await Content.findById(id);
    if (!content) {
      return res.status(404).json({
        success: false,
        message: 'Güncellenecek içerik bulunamadı.'
      });
    }

    if (input.title !== undefined) {
      content.title = input.title.trim();
      // The URL is frozen once the item has been published.
      if (!content.publishedAt) content.slug = await uniqueSlug(Content, content.title, { excludeId: content._id, fallback: 'yazi' });
    }
    if (input.body !== undefined) content.body = input.body;
    if (input.summary !== undefined) content.summary = input.summary ?? ''; // empty → regenerated from body on save
    if (input.isFeatured !== undefined) content.isFeatured = input.isFeatured === true || input.isFeatured === 'true';
    if (input.type !== undefined) content.type = input.type;
    if (input.status !== undefined) {
      content.status = input.status;
      if (input.status === 'PUBLISHED' && !content.publishedAt) content.publishedAt = new Date();
    }

    const previousCoverImageUrl = content.coverImageUrl;
    let coverImageChanged = false;

    // If new cover image uploaded or provided
    if (req.file) {
      content.coverImageUrl = resolveCoverImageUrl(req);
      coverImageChanged = true;
    } else if (input.coverImageUrl !== undefined) {
      if (input.coverImageUrl !== previousCoverImageUrl) {
        content.coverImageUrl = input.coverImageUrl || null;
        coverImageChanged = true;
      }
    }

    await content.save();

    if (coverImageChanged && previousCoverImageUrl && previousCoverImageUrl !== content.coverImageUrl) {
      await unlinkLocalPublicImage(previousCoverImageUrl);
    }

    return res.status(200).json({
      success: true,
      message: 'İçerik başarıyla güncellendi.',
      data: content
    });
  } catch (error) {
    next(error);
  }
};

/**
 * @desc    Delete post or announcement
 * @route   DELETE /api/v1/content/:id
 * @access  Private (ORGANIZER, ADMIN)
 */
const deleteContent = async (req, res, next) => {
  try {
    const { id } = req.params;

    const deleted = await Content.findByIdAndDelete(id);
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Silinecek içerik bulunamadı.'
      });
    }

    if (deleted.coverImageUrl) {
      await unlinkLocalPublicImage(deleted.coverImageUrl);
    }

    return res.status(200).json({
      success: true,
      message: 'İçerik başarıyla silindi.'
    });
  } catch (error) {
    next(error);
  }
};

module.exports = {
  getPublicContent,
  getPublicContentBySlug,
  getFeaturedContent,
  getAdminContent,
  createContent,
  updateContent,
  deleteContent
};

