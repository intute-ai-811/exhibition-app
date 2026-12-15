// Deterministic, offline heuristics. Prefer a blank or flagged field over a
// confident-looking guess when text is ambiguous.
// Keep a Latin-safe fallback for older native JS engines with no Unicode
// property escape support (ML Kit's configured recognizer is Latin).
function unicodePattern(pattern, fallback, flags) {
  try { return new RegExp(pattern, flags); }
  catch { return new RegExp(fallback, flags.replace('u', '')); }
}
const EMAIL = unicodePattern(String.raw`[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.[\p{L}]{2,}`, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}', 'giu');
const NAME_CHARACTERS = unicodePattern(String.raw`^[\p{L}\p{M}.'’ -]+$`, "^[A-Za-zÀ-ÖØ-öø-ÿĀ-ž.'’ -]+$", 'u');
const NON_WORD = unicodePattern(String.raw`[^\p{L}\p{N}]`, '[^A-Za-z0-9À-ÖØ-öø-ÿĀ-ž]', 'gu');
const WEB = /(?:https?:\/\/|www\.)[a-z0-9][a-z0-9.-]*\.[a-z]{2,}(?:[/:?#][^\s<>"']*)?|\b(?:[a-z0-9-]+\.)+(?:co\.in|co\.uk|com|org|net|in|io|ai|biz|info|tech|de|fr|ae|sg|uk|us|eu|ca|au|jp|xyz|me)(?:\/[a-z0-9._~:/?#%&=+-]*)?(?![a-z0-9.-])/gi;
const TITLE = /\b(?:CEO|CTO|CFO|COO|CMO|CIO|CXO|MD|VP|SVP|director|manager|engineer|developer|founder|co-founder|owner|partner|consultant|president|lead|head|executive|specialist|officer|architect|coordinator|chairman|chairperson|proprietor|representative|sales associate|business development|account executive|general manager|marketing executive)\b/i;
const COMPANY = /\b(?:pvt\.?\s*ltd\.?|private limited|limited|ltd\.?|llp|llc|inc\.?|corp(?:oration)?|gmbh|ag|technologies|solutions|services|systems|industries|enterprises|group|motors|manufacturing|international|associates|company|labs|consulting)\b/i;
const ADDRESS = /\b(?:road|street|avenue|lane|sector|phase|floor|building|tower|complex|plot|suite|postal|pincode|zip|nagar|near|opposite|address|district|city|parkway|boulevard|highway|block|unit|p\.o\. box)\b/i;
const CONTACT_LABEL = /^(?:e-?mail|e|mail|mobile|mob|m|tel(?:ephone)?|t|phone|cell|whatsapp|fax|web(?:site)?|w|url|office|contact)\s*[:.\-]/i;
const GENERIC_WORD = /\b(?:welcome|quality|innovation|excellence|your|our|leading|worldwide|global|future|trusted|technology|solutions|services|sales|marketing|support|team|department|division|contact|office|www|website|email|mobile|phone|customer|business|engineering|design|specialist|development|exhibition)\b/i;
const FREE_EMAIL = /^(?:gmail|googlemail|yahoo|ymail|hotmail|outlook|live|msn|icloud|me|aol|protonmail|proton|gmx|rediffmail|mail|zoho|yandex)$/i;
const SOCIAL_HOST = /^(?:linkedin|facebook|instagram|twitter|x|youtube|linktr|github|wa|tiktok)$/i;
const INDIAN_SURNAMES = new Set('kumar singh sharma gupta verma patel reddy rao nair iyer das jain agarwal mehta shah yadav choudhary banerjee ghosh mishra pandey tiwari kaur devi malhotra khanna kapoor bansal mittal goyal sethi bhatt joshi pandit desai trivedi parikh modi menon pillai varma chatterjee mukherjee sengupta soni'.split(' '));

function unique(values, key = value => value.toLowerCase()) {
  const seen = new Set();
  return values.filter(value => {
    const normalized = key(value);
    if (seen.has(normalized)) return false;
    seen.add(normalized);
    return true;
  });
}

function normalizeText(text) {
  return String(text ?? '').normalize('NFKC').replace(/\u00a0/g, ' ').replace(/[–—−]/g, '-');
}

function domainBrand(input) {
  if (!input) return null;
  const host = input.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/:?#]/)[0];
  const parts = host.split('.').filter(Boolean);
  if (parts.length < 2) return null;
  const multi = /^(?:co|com|org|net|ac|gov)$/.test(parts[parts.length - 2]) && parts[parts.length - 1].length === 2;
  return parts[parts.length - (multi ? 3 : 2)] || null;
}

function companyFromDomain(input) {
  const brand = domainBrand(input);
  if (!brand || brand.length < 2 || FREE_EMAIL.test(brand) || SOCIAL_HOST.test(brand)) return null;
  return brand.replace(/[-_]/g, ' ').split(' ').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
}

const compact = value => value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(NON_WORD, '');
const stripLabel = value => value.replace(/^(?:name|company|organization|organisation|designation|job title|title|position)\s*[:\-]\s*/i, '').trim();

function readPhones(lines) {
  const found = [];
  lines.forEach((line, index) => {
    if (/^\s*(?:fax|pin(?:code)?|zip|gstin|gst|tax|cin|registration|id|passport)\b/i.test(line)) return;
    const withoutContacts = line.replace(EMAIL, ' ').replace(WEB, ' ');
    const mobile = /\b(?:mobile|mob|cell|whatsapp)\b|^\s*m\s*[:.]/i.test(withoutContacts);
    const labelled = mobile || /\b(?:tel|telephone|phone|contact)\b|^\s*t\s*[:.]/i.test(withoutContacts);
    if (!labelled && ADDRESS.test(withoutContacts)) return;
    const candidates = (withoutContacts.match(/(?:\+|00)?(?:\(\d{1,4}\)|\d)(?:[\d(). -]*\d)?/g) || [])
      .flatMap(candidate => {
        // Two complete local numbers sometimes appear on the same OCR line
        // separated only by whitespace. Do not concatenate them as one number.
        const chunks = candidate.trim().split(/\s+/);
        return chunks.length > 1 && chunks.every(chunk => /^\d{10}$/.test(chunk)) ? chunks : [candidate];
      });
    for (let candidate of candidates) {
      candidate = candidate.trim();
      const international = /^(?:\+|00)/.test(candidate);
      let digits = (international ? candidate.replace(/\(0\)/g, '') : candidate).replace(/\D/g, '');
      if (candidate.startsWith('00')) digits = digits.slice(2);
      if (digits.length < 7 || digits.length > 15 || /^0+$/.test(digits)) continue;
      if (!international && !labelled && digits.length !== 10) continue;
      if (/^\d{4}-\d{2}-\d{2}$|^\d{2}-\d{2}-\d{4}$/.test(candidate)) continue;
      // Without an explicit international prefix, preserve the digits rather
      // than assuming the visitor is from India.
      const value = international ? '+' + digits : digits;
      found.push({ value, score: (mobile ? 30 : labelled ? 15 : 0) + (international ? 5 : 0), index });
    }
  });
  found.sort((a, b) => b.score - a.score || a.index - b.index);
  const key = value => {
    const digits = value.replace(/\D/g, '');
    return digits.length === 12 && digits.startsWith('91') ? digits.slice(2) : digits.length === 11 && digits.startsWith('0') ? digits.slice(1) : digits;
  };
  const ranked = new Map();
  for (const { value } of found) {
    const normalized = key(value);
    const previous = ranked.get(normalized);
    // Preserve an explicit country code when the same contact appears again
    // in a local format on the other side of the card.
    if (!previous || (!previous.startsWith('+') && value.startsWith('+'))) ranked.set(normalized, value);
  }
  return [...ranked.values()];
}

function extractCardFields(rawText) {
  const raw = String(rawText ?? '');
  const text = normalizeText(raw);
  const lines = unique(text.split(/\r?\n/).map(line => line.trim()).filter(Boolean));
  const result = {
    name: null, designation: null, company_name: null,
    phone_primary: null, phone_secondary: null, email_primary: null, email_secondary: null,
    company_website: null, personal_website: null, raw_ocr: raw,
    review_fields: [],
  };

  const emails = unique((text.match(EMAIL) || []).map(email => email.replace(/[.,;:]+$/, '')));
  const websites = unique((text.replace(EMAIL, ' ').match(WEB) || []).map(site => site.replace(/[.,;:!?\])]+$/, '')),
    site => site.toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/$/, ''));
  const phones = readPhones(lines);
  [result.email_primary, result.email_secondary] = [emails[0] || null, emails[1] || null];
  [result.phone_primary, result.phone_secondary] = [phones[0] || null, phones[1] || null];
  const businessDomains = emails.map(email => email.split('@')[1]).filter(companyFromDomain);
  const companyWeb = websites.find(site => businessDomains.some(domain => domainBrand(domain) === domainBrand(site))) ||
    websites.find(site => !SOCIAL_HOST.test(domainBrand(site) || '') && !FREE_EMAIL.test(domainBrand(site) || ''));
  result.company_website = companyWeb || null;
  result.personal_website = websites.find(site => site !== companyWeb) || null;

  const contactLine = line => CONTACT_LABEL.test(line) || /@|https?:\/\/|www\./i.test(line) || /\d{5,}/.test(line) ||
    (line.replace(EMAIL, '').match(WEB) || []).length > 0;
  const designationIndex = lines.findIndex(line =>
    !contactLine(line) && line.length <= 100 && (/^(?:designation|job title|title|position)\s*[:\-]/i.test(line) ||
      (TITLE.test(line) && !COMPANY.test(line) && !ADDRESS.test(line))));
  if (designationIndex >= 0) result.designation = stripLabel(lines[designationIndex]);

  // Names are never manufactured from an email address. An email local part
  // can corroborate a printed candidate, including non-Indian names.
  const nameCandidates = [];
  for (const [index, original] of lines.entries()) {
    const explicit = /^name\s*[:\-]/i.test(original);
    let line = stripLabel(original).replace(/^(?:mr|mrs|ms|miss|dr|prof)\.?\s+/i, '');
    const words = line.split(/\s+/);
    if ((!explicit && (words.length < 2 || words.length > 5)) || line.length > 60 ||
      !NAME_CHARACTERS.test(line) || contactLine(original) ||
      COMPANY.test(line) || TITLE.test(line) || ADDRESS.test(line) || GENERIC_WORD.test(line)) continue;
    const tokens = words.map(compact).filter(word => word.length > 1);
    if (tokens.length < 2 && !explicit) continue;
    let score = explicit ? 100 : 12;
    if (tokens.some(token => INDIAN_SURNAMES.has(token))) score += 18;
    if (designationIndex >= 0 && (index === designationIndex - 1 || index === designationIndex + 1)) score += 22;
    if (index < 4) score += 5;
    if (emails.some(email => {
      const local = compact(email.split('@')[0]);
      return tokens.filter(token => local.includes(token)).length >= 2;
    })) score += 35;
    if (line === line.toUpperCase() && /[A-Z]/.test(line)) score -= 4;
    nameCandidates.push({ line, score });
  }
  nameCandidates.sort((a, b) => b.score - a.score);
  if (nameCandidates[0] && nameCandidates[0].score >= 27 &&
      (!nameCandidates[1] || nameCandidates[0].score - nameCandidates[1].score >= 5)) result.name = nameCandidates[0].line;
  if (!result.name || nameCandidates[0]?.score < 50) result.review_fields.push('name');

  const companyCandidates = [];
  const brands = [...businessDomains, ...(companyWeb ? [companyWeb] : [])].map(companyFromDomain).filter(Boolean);
  for (const [index, original] of lines.entries()) {
    const explicit = /^(?:company|organization|organisation)\s*[:\-]/i.test(original);
    const line = stripLabel(original);
    if (line === result.name || line === result.designation || !line || line.length > 80 ||
      contactLine(original) || ADDRESS.test(line) || (TITLE.test(line) && !COMPANY.test(line))) continue;
    let score = explicit ? 100 : 0;
    if (COMPANY.test(line)) score += 38;
    if (brands.some(brand => compact(line).includes(compact(brand)))) score += 40;
    if (line === line.toUpperCase() && /[A-Z]/.test(line)) score += 5;
    if (index < 3) score += 4;
    if (score >= 35) companyCandidates.push({ line, score });
  }
  companyCandidates.sort((a, b) => b.score - a.score);
  if (companyCandidates[0]) {
    result.company_name = companyCandidates[0].line;
    if (companyCandidates[0].score < 65 ||
        (companyCandidates[1] && companyCandidates[0].score - companyCandidates[1].score < 5)) result.review_fields.push('company_name');
  } else {
    result.company_name = brands[0] || null;
    result.review_fields.push('company_name');
  }

  if (!result.email_primary && !result.phone_primary) result.review_fields.push('contact');
  return result;
}

function assessScan(rawText, fields = extractCardFields(rawText)) {
  const readable = normalizeText(rawText).replace(NON_WORD, '').length;
  if (!readable) return 'empty';
  if (readable < 18 || (!fields.name && !fields.email_primary && !fields.phone_primary && !fields.company_name)) return 'limited';
  return 'readable';
}

module.exports = { extractCardFields, assessScan };
