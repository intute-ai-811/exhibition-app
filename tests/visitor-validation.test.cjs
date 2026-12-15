const { test } = require('node:test');
const assert = require('node:assert/strict');
const { normalizeEmail, normalizePhone, validateVisitor, matchesContact } = require('../Logic/visitorValidation');

const visitor = { name: 'Amit Sharma', email: 'amit@example.com', whatsapp: '+91 98765 43210' };
test('valid contact details pass validation', () => {
  assert.equal(validateVisitor(visitor), null);
  assert.equal(validateVisitor({ ...visitor, email: '' }), null);
  assert.equal(validateVisitor({ ...visitor, whatsapp: '' }), null);
});
test('empty or malformed visitor data is rejected', () => {
  assert.match(validateVisitor({ ...visitor, name: '  ' }), /name/);
  assert.match(validateVisitor({ ...visitor, email: '', whatsapp: '' }), /mobile number or email/);
  assert.match(validateVisitor({ ...visitor, email: 'invalid@' }), /valid email/);
  assert.match(validateVisitor({ ...visitor, whatsapp: '123abc456789' }), /valid mobile/);
  assert.match(validateVisitor({ ...visitor, whatsapp: '123' }), /valid mobile/);
});
test('contact normalization identifies common formats', () => {
  assert.equal(normalizeEmail(' Amit@Example.COM '), 'amit@example.com');
  assert.equal(normalizePhone('+91 98765-43210'), '9876543210');
  assert.equal(normalizePhone('00919876543210'), '9876543210');
  assert.equal(normalizePhone('09876543210'), '9876543210');
  assert.equal(normalizePhone('+44 20 1234 5678'), '442012345678');
});
test('duplicate detection uses phone OR email and never matches empty values', () => {
  assert.equal(matchesContact(visitor, { email: ' AMIT@example.COM ', whatsapp: '' }), true);
  assert.equal(matchesContact(visitor, { email: '', whatsapp: '9876543210' }), true);
  assert.equal(matchesContact(visitor, { email: 'other@example.com', whatsapp: '1234567890' }), false);
  assert.equal(matchesContact({ email: '', whatsapp: '' }, { email: '', whatsapp: '' }), false);
});

test('alternate contact methods are validated and checked against either stored contact', () => {
  const alternate = { name: 'Sam Lee', email: '', whatsapp: '', secondaryEmail: 'sam@example.com', secondaryPhone: '+44 7700 900123' };
  assert.equal(validateVisitor(alternate), null);
  assert.match(validateVisitor({ ...alternate, secondaryEmail: 'bad' }), /alternate email/);
  assert.match(validateVisitor({ ...alternate, secondaryPhone: '123' }), /alternate mobile/);
  assert.equal(matchesContact(alternate, { email: 'SAM@example.com', whatsapp: '' }), true);
  assert.equal(matchesContact(alternate, { email: '', whatsapp: '+44 7700 900123' }), true);
  assert.equal(matchesContact({ email: 'x@example.com', whatsapp: '' }, { email: '', whatsapp: '', secondaryEmail: 'X@example.com' }), true);
});
