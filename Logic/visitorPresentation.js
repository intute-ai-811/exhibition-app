const { normalizePhone } = require('./visitorValidation');

function dashboardCounts(records, now = new Date()) {
  const date = now.toDateString();
  const today = records.filter(record => record.createdAt && new Date(record.createdAt).toDateString() === date);
  return {
    today: today.length,
    importantToday: today.filter(record => record.leadImportance === 'Important').length,
    total: records.length,
  };
}

function filterVisitors(records, query) {
  const term = query.trim().toLowerCase();
  if (!term) return records;
  const numberQuery = /^[+\d\s().-]+$/.test(term) ? normalizePhone(term) : '';
  return records.filter(record =>
    [record.name, record.company, record.email, record.whatsapp, record.designation, record.secondaryEmail, record.secondaryPhone, record.companyWebsite, record.personalWebsite]
      .some(value => String(value ?? '').toLowerCase().includes(term)) ||
    Boolean(numberQuery && [record.whatsapp, record.secondaryPhone].some(value => normalizePhone(value).includes(numberQuery)))
  );
}
module.exports = { dashboardCounts, filterVisitors };

function applyVisitorFilters(records, filters, now = new Date()) {
  const date = now.toDateString();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6).getTime();
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  return filterVisitors(records, filters.query || '').filter(record =>
    (filters.exhibition === undefined || filters.exhibition === 'all' || (record.exhibitionId || '') === filters.exhibition) &&
    (!filters.priority || record.leadImportance === filters.priority) &&
    (!filters.category || (record.visitorCategory || '').trim() === filters.category) &&
    (!filters.client || record.clientType === filters.client) &&
    (!filters.today || new Date(record.createdAt).toDateString() === date) &&
    (filters.period !== 'week' || (new Date(record.createdAt).getTime() >= start && new Date(record.createdAt).getTime() < end))
  );
}
module.exports.applyVisitorFilters = applyVisitorFilters;
