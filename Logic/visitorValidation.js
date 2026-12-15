// Pure helpers, shared by registration and duplicate detection.
function normalizeEmail(value) {
  return String(value ?? '').trim().toLowerCase();
}

function normalizePhone(value) {
  let digits = String(value ?? '').replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.length === 12 && digits.startsWith('91')) digits = digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) digits = digits.slice(1);
  return digits;
}

function validateVisitor(form) {
  if (!form.name.trim()) return 'Enter the visitor’s name.';
  const emails = [form.email, form.secondaryEmail].map(normalizeEmail);
  const phones = [form.whatsapp, form.secondaryPhone].map(value => String(value ?? '').trim());
  if (!emails.some(Boolean) && !phones.some(Boolean)) return 'Enter a mobile number or email address.';
  for (const [index, email] of emails.entries()) {
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return index ? 'Enter a valid alternate email address.' : 'Enter a valid email address.';
    }
  }
  for (const [index, phone] of phones.entries()) {
    if (phone && (!/^\+?[\d\s().-]+$/.test(phone) || !/^\d{7,15}$/.test(normalizePhone(phone)))) {
      return index ? 'Enter a valid alternate mobile number.' : 'Enter a valid mobile number (include country code if needed).';
    }
  }
  return null;
}

function matchesContact(a, b) {
  const emailsA = [a.email, a.secondaryEmail].map(normalizeEmail).filter(Boolean);
  const emailsB = [b.email, b.secondaryEmail].map(normalizeEmail).filter(Boolean);
  const phonesA = [a.whatsapp, a.secondaryPhone].map(normalizePhone).filter(Boolean);
  const phonesB = [b.whatsapp, b.secondaryPhone].map(normalizePhone).filter(Boolean);
  return emailsA.some(email => emailsB.includes(email)) || phonesA.some(phone => phonesB.includes(phone));
}

module.exports = { normalizeEmail, normalizePhone, validateVisitor, matchesContact };
