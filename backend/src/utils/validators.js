// Allowed email domains: Gmail and Pamukkale University
const PAU_OR_GMAIL_REGEX = /^[a-zA-Z0-9._%+-]+@(gmail\.com|pau\.edu\.tr|posta\.pau\.edu\.tr)$/i;
const GENERAL_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Validates if an email is a valid PAU or Gmail address
 * @param {string} email
 * @returns {boolean}
 */
const isValidPauOrGmail = (email) => {
  if (!email || typeof email !== 'string') return false;
  return PAU_OR_GMAIL_REGEX.test(email.trim());
};

/**
 * Validates any standard email address
 * @param {string} email
 * @returns {boolean}
 */
const isValidEmail = (email) => {
  if (!email || typeof email !== 'string') return false;
  return GENERAL_EMAIL_REGEX.test(email.trim());
};

/**
 * Validates registration input
 * @param {Object} data
 * @returns {Array<string>} list of validation error messages
 */
const validateRegisterInput = (data) => {
  const errors = [];
  const { fullName, email, password } = data || {};

  if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
    errors.push('Ad ve soyad en az 2 karakter olmalıdır.');
  }

  if (!email || typeof email !== 'string' || !isValidPauOrGmail(email)) {
    errors.push('E-posta adresi geçerli bir Pamukkale Üniversitesi (@pau.edu.tr / @posta.pau.edu.tr) veya Gmail adresi olmalıdır.');
  }

  if (!password || typeof password !== 'string' || password.length < 8) {
    errors.push('Şifre en az 8 karakter uzunluğunda olmalıdır.');
  }

  return errors;
};

/**
 * Validates login input
 * @param {Object} data
 * @returns {Array<string>} list of validation error messages
 */
const validateLoginInput = (data) => {
  const errors = [];
  const { email, password } = data || {};

  if (!email || typeof email !== 'string' || !isValidEmail(email)) {
    errors.push('Geçerli bir e-posta adresi giriniz.');
  }

  if (!password || typeof password !== 'string') {
    errors.push('Şifre alanı zorunludur.');
  }

  return errors;
};

/**
 * Validates content creation/update input
 * @param {Object} data
 * @returns {Array<string>} list of validation error messages
 */
const validateContentInput = (data, isUpdate = false) => {
  const errors = [];
  const { title, body, summary, type, status, isFeatured, coverImageUrl } = data || {};

  for (const [key, val] of Object.entries({ title, body, summary, type, status, coverImageUrl })) {
    if (val !== undefined && val !== null && typeof val !== 'string') {
      errors.push(`${key} alanı metin (string) türünde olmalıdır.`);
    }
  }
  if (errors.length > 0) return errors;

  if (!isUpdate || title !== undefined) {
    if (!title?.trim()) errors.push('İçerik başlığı zorunludur.');
    else if (title.trim().length > 200) errors.push('Başlık en fazla 200 karakter olabilir.');
  }

  if ((!isUpdate || body !== undefined) && !body?.trim()) {
    errors.push('İçerik metni zorunludur.');
  }

  if (summary && summary.trim().length > 300) {
    errors.push('Özet en fazla 300 karakter olabilir.');
  }

  if ((!isUpdate || type !== undefined) && !['POST', 'ANNOUNCEMENT'].includes(type)) {
    errors.push('İçerik türü yalnızca POST veya ANNOUNCEMENT olabilir.');
  }

  if (status !== undefined && !['DRAFT', 'PUBLISHED'].includes(status)) {
    errors.push('İçerik durumu yalnızca DRAFT veya PUBLISHED olabilir.');
  }

  if (isFeatured !== undefined && ![true, false, 'true', 'false'].includes(isFeatured)) {
    errors.push('isFeatured alanı true veya false olmalıdır.');
  }

  return errors;
};

module.exports = {
  isValidPauOrGmail,
  isValidEmail,
  validateRegisterInput,
  validateLoginInput,
  validateContentInput
};

