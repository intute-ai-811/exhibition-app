const { test } = require('node:test');
const assert = require('node:assert/strict');
const { extractCardFields, assessScan } = require('../Logic/Extraction');

test('prefers printed company, extracts formatted Indian contacts and a real website', () => {
  const raw = 'Amit Sharma\nSales Manager\nABC Technologies Pvt Ltd\nMob: +91 98765 43210\nEmail: amit@abctech.co.in\nwww.abctech.co.in';
  const fields = extractCardFields(raw);
  assert.equal(fields.name, 'Amit Sharma');
  assert.equal(fields.designation, 'Sales Manager');
  assert.equal(fields.company_name, 'ABC Technologies Pvt Ltd');
  assert.equal(fields.phone_primary, '+919876543210');
  assert.equal(fields.email_primary, 'amit@abctech.co.in');
  assert.equal(fields.company_website, 'www.abctech.co.in');
  assert.equal(fields.raw_ocr, raw);
});

test('supports international phone formats and prioritizes mobile over office phone', () => {
  const fields = extractCardFields('Jane O’Connor\nChief Executive Officer\nNorthwind LLC\nTel: +1 (212) 555-0199\nMobile: 0044 7700 900123\njane@northwind.com\ninfo@northwind.com\nhttps://northwind.com\nlinkedin.com/in/jane');
  assert.equal(fields.name, 'Jane O’Connor');
  assert.equal(fields.phone_primary, '+447700900123');
  assert.equal(fields.phone_secondary, '+12125550199');
  assert.equal(fields.email_secondary, 'info@northwind.com');
  assert.equal(fields.company_website, 'https://northwind.com');
  assert.equal(fields.personal_website, 'linkedin.com/in/jane');
});

test('never assumes India country code for an unprefixed number', () => {
  const fields = extractCardFields('Name: Sam Lee\nPhone: (212) 555-0199\nsam@gmail.com');
  assert.equal(fields.phone_primary, '2125550199');
  assert.equal(fields.company_name, null);
  assert.equal(fields.company_website, null);
});

test('handles accented names and does not confuse personal email with company', () => {
  const fields = extractCardFields('MARIA GARCÍA\nDIRECTOR\nmaria.garcia@gmail.com\n+34 612 345 678');
  assert.equal(fields.name, 'MARIA GARCÍA');
  assert.equal(fields.company_name, null);
  assert.ok(fields.review_fields.includes('company_name'));
});

test('combines two sides and removes repeated contacts and repeated name lines', () => {
  const fields = extractCardFields('Amit Sharma\nDirector\nABC Industries\namit@abc.com\n+91 9876543210\n\nAmit Sharma\nABC Industries\nAMIT@ABC.COM\nMobile: 9876543210\ninfo@abc.com\nwww.abc.com');
  assert.equal(fields.name, 'Amit Sharma');
  assert.equal(fields.email_primary, 'amit@abc.com');
  assert.equal(fields.email_secondary, 'info@abc.com');
  assert.equal(fields.phone_secondary, null);
  assert.equal(fields.company_website, 'www.abc.com');
});

test('ignores fax, postal codes, registration IDs and unclear marketing text', () => {
  const fields = extractCardFields('Quality You Can Trust\nSector 12, Delhi 201301\nFax: +1 222 333 4444\nGSTIN: 1234567890123\nPIN: 201301\ncontact@gmail.com');
  assert.equal(fields.name, null);
  assert.equal(fields.phone_primary, null);
  assert.equal(fields.company_name, null);
  assert.ok(fields.review_fields.includes('name'));
});

test('marks unreadable and sparse OCR without claiming pixel-based blur detection', () => {
  assert.equal(assessScan('  -* '), 'empty');
  assert.equal(assessScan('AB'), 'limited');
  assert.equal(assessScan('Amit Sharma\nDirector\nABC Industries\namit@abc.com'), 'readable');
});

test('preserves explicit country code when local format is repeated and separates adjacent local numbers', () => {
  const fields = extractCardFields('Phone: +91 98765 43210\nMobile: 9876543210 9999988888');
  assert.equal(fields.phone_primary, '+919876543210');
  assert.equal(fields.phone_secondary, '9999988888');
});
