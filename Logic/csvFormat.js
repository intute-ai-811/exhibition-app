// Spreadsheet-safe cells: preserve quotes/newlines and neutralize formulas
// originating from untrusted OCR or manually entered values.
function escapeCSVCell(value) {
  let cell = Array.isArray(value) ? JSON.stringify(value) : String(value ?? '');
  if (/^\s*[=+\-@]/.test(cell) || /^[\t\r\n]/.test(cell)) cell = "'" + cell;
  return '"' + cell.replace(/"/g, '""') + '"';
}
function rowToCSV(row, columns) {
  return columns.map(key => escapeCSVCell(row[key])).join(',');
}
module.exports = { escapeCSVCell, rowToCSV };
