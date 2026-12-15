import test from 'node:test';
import assert from 'node:assert/strict';
import { csvRows, failureText, jsonRows, toCsv } from '../src/lib/fileRows.ts';

test('CSV: quotes, thousands separators and empty lines', () => {
  assert.deepEqual(csvRows('Product,2024\r\n"Bikes, road","$1,200"\r\n\r\n"The ""A"" line",x'), [{ Product: 'Bikes, road', 2024: 1200 }, { Product: 'The "A" line', 2024: 'x' }]);
  assert.deepEqual(csvRows('Product,2024'), []);
});

test('JSON: a list, a list one level down, or an object per row', () => {
  const rows = [{ Product: 'Bikes', 2024: 5 }];
  assert.deepEqual(jsonRows(rows), rows);
  assert.deepEqual(jsonRows({ unit: '$K', sales: rows }), rows);
  assert.deepEqual(jsonRows({ Bikes: { 2024: 5 } }), [{ Name: 'Bikes', 2024: 5 }]);
  for (const none of [null, 5, 'x', [], [1, 2], {}, { a: 1 }, { paragraphs: ['a'], paragraph_count: 1 }]) assert.deepEqual(jsonRows(none), []);
});

test('rows survive the way through CSV', () => {
  const rows = [{ Product: 'Bikes, "road"', 2024: 5 }, { Product: 'Locks', 2024: 1.5 }];
  assert.deepEqual(csvRows(toCsv(rows, ['Product', '2024'])), rows);
});

test('a failed upload always gives a readable reason', () => {
  assert.equal(failureText({ response: { data: { detail: [{ msg: 'Input should be an object' }] } } }), 'Input should be an object');
  assert.equal(failureText({ response: { data: { detail: 'Too large' } } }), 'Too large');
  assert.equal(failureText(new Error('It is not valid JSON.')), 'It is not valid JSON.');
  assert.equal(failureText({ response: { data: {} }, message: 'Request failed with status code 500' }), 'Please check the file and try again.');
});
