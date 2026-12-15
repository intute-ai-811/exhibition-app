const { test } = require('node:test');
const assert = require('node:assert/strict');
const { dashboardCounts, filterVisitors } = require('../Logic/visitorPresentation');

test('dashboard counts today using the device date and retains historical totals', () => {
  const now = new Date(2026, 11, 15, 12);
  const records = [
    { createdAt: new Date(2026, 11, 15, 0, 1).toISOString(), leadImportance: 'Important' },
    { createdAt: new Date(2026, 11, 15, 9).toISOString(), leadImportance: 'Average' },
    { createdAt: new Date(2026, 11, 14, 23, 59).toISOString(), leadImportance: 'Important' },
    { createdAt: null, leadImportance: 'Important' },
  ];
  assert.deepEqual(dashboardCounts(records, now), { today: 2, importantToday: 1, total: 4 });
});

test('visitor search handles case, formatted phone numbers and old null fields', () => {
  const records = [
    { name: 'Amit Sharma', company: 'ABC Technologies', email: 'amit@example.com', whatsapp: '+91 98765-43210', designation: null },
    { name: 'Neha Gupta', company: null, email: null, whatsapp: null, designation: 'Director' },
  ];
  assert.deepEqual(filterVisitors(records, '  ABC  '), [records[0]]);
  assert.deepEqual(filterVisitors(records, '9876543210'), [records[0]]);
  assert.deepEqual(filterVisitors(records, 'director'), [records[1]]);
  assert.deepEqual(filterVisitors(records, 'other'), []);
  assert.deepEqual(filterVisitors(records, ''), records);
});

test('visitor search includes alternate phones, emails and websites', () => {
  const record = { name: 'Visitor', email: '', whatsapp: '', company: '', designation: '', secondaryPhone: '+91 99999 88888', secondaryEmail: 'second@example.com', companyWebsite: 'example.com' };
  assert.deepEqual(filterVisitors([record], '9999988888'), [record]);
  assert.deepEqual(filterVisitors([record], 'second@'), [record]);
  assert.deepEqual(filterVisitors([record], 'example.com'), [record]);
});

test('combined exhibition, priority, client, category and date filters are applied together', () => {
  const { applyVisitorFilters } = require('../Logic/visitorPresentation');
  const today = new Date(2026, 11, 15, 12);
  const base = { name:'Amit', company:'ABC', email:'amit@example.com', whatsapp:'', designation:'Manager', createdAt:today.toISOString(), exhibitionId:'expo', leadImportance:'Important', visitorCategory:'Vendor', clientType:'Compage' };
  const records = [base, {...base, exhibitionId:''}, {...base, clientType:'Intute AI'}, {...base, createdAt:new Date(2026,11,14).toISOString()}];
  assert.deepEqual(applyVisitorFilters(records,{query:'ABC',exhibition:'expo',priority:'Important',category:'Vendor',client:'Compage',today:true},today),[base]);
  assert.deepEqual(applyVisitorFilters(records,{exhibition:''}),[records[1]]);
});

test('last seven days uses local calendar boundaries', () => {
  const { applyVisitorFilters } = require('../Logic/visitorPresentation');
  const now = new Date(2026, 11, 15, 12);
  const records = [9, 8, 15, 16].map(day => ({createdAt:new Date(2026,11,day,0).toISOString()}));
  assert.deepEqual(applyVisitorFilters(records,{period:'week'},now),[records[0],records[2]]);
});
