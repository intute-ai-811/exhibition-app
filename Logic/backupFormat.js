// Versioned backup format; never restore paths or numeric database row IDs
// supplied by a backup. Media content is decoded into new managed files.
const FORM_KEYS = ['name','designation','email','whatsapp','company','secondaryEmail','secondaryPhone','companyWebsite','personalWebsite','comments','visitorCategory','leadImportance','clientType','exhibitionId'];
const validKey = value => typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
const str = value => typeof value === 'string' && value.length <= 200000;
const mediaOK = image => image && typeof image === 'object' &&
  /^(jpg|jpeg|png|heic|heif|webp)$/i.test(image.extension) &&
  typeof image.base64 === 'string' && image.base64.length <= 24000000 &&
  image.base64.length > 0 && image.base64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(image.base64);

function validateBackup(value) {
  if (!value || value.format !== 'ExhibitionApp' || value.version !== 1 ||
      !str(value.createdAt) || typeof value.includesPhotos !== 'boolean' || !Number.isSafeInteger(value.missingPhotos) || value.missingPhotos < 0 || !Array.isArray(value.exhibitions) || !Array.isArray(value.visitors) ||
      value.visitors.length > 50000 || value.exhibitions.length > 10000) throw new Error('Unsupported or damaged backup');
  const eventKeys = new Set();
  for (const event of value.exhibitions) {
    if (!event || !validKey(event.id) || eventKeys.has(event.id) || !str(event.name) || !event.name.trim() ||
        !str(event.location) || !str(event.createdAt)) throw new Error('Invalid exhibition backup');
    eventKeys.add(event.id);
  }
  const keys = new Set();
  for (const record of value.visitors) {
    if (!record || !validKey(record.recordKey) || keys.has(record.recordKey) || !str(record.createdAt) ||
        !str(record.updatedAt) || !str(record.raw_ocr) || !record.form || !FORM_KEYS.every(key => str(record.form[key])) ||
        (record.form.exhibitionId && !eventKeys.has(record.form.exhibitionId)) ||
        (record.selfie !== null && !mediaOK(record.selfie)) || !Array.isArray(record.cards) ||
        record.cards.length > 2 || !record.cards.every(mediaOK)) throw new Error('Invalid visitor backup');
    keys.add(record.recordKey);
  }
  return value;
}
function missingRecords(records, existingKeys) {
  const existing = new Set(existingKeys);
  return records.filter(record => !existing.has(record.recordKey));
}
module.exports = { validateBackup, missingRecords };
