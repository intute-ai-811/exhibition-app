const { test } = require('node:test');
const assert = require('node:assert/strict');
const { escapeCSVCell, rowToCSV } = require('../Logic/csvFormat');

test('CSV quotes commas, quotes, newlines and nulls', () => {
  assert.equal(escapeCSVCell('A, B "Quoted"\nnext'), '"A, B ""Quoted""\nnext"');
  assert.equal(escapeCSVCell(null), '""');
  assert.equal(rowToCSV({name:'Amit',notes:'one,two'},['name','notes']), '"Amit","one,two"');
});

test('formula-like OCR and contact values are written as safe text', () => {
  for (const value of ['=1+1','+919876543210','-2','@cmd','  =1','\t=1','\r=1']) {
    assert.equal(escapeCSVCell(value), '"' + "'" + value + '"');
  }
});

test('attachment references retain structured paths rather than ambiguous comma lists', () => {
  assert.equal(escapeCSVCell(['/a,b.jpg','/c.jpg']), '"[""/a,b.jpg"",""/c.jpg""]"');
});
