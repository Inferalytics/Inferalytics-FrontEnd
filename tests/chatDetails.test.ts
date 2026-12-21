import test from 'node:test';
import assert from 'node:assert/strict';
import { splitDetails } from '../src/lib/chatDetails.ts';

test('tables, code and calculation runs go behind Details', () => {
  const text = [
    'I added Revenue and Cost for 2024–2027.',
    '| Row | 2024 |\n|---|---|\n| Revenue | 120 |',
    'Revenue = 30 × 4 = 120\nCost = 120 × 0.8 = 96',
    '```\nprint(1)\n```',
    'Want me to add a Profit row?',
  ].join('\n\n');
  const { said, details } = splitDetails(text);
  assert.equal(said, 'I added Revenue and Cost for 2024–2027.\n\nWant me to add a Profit row?');
  assert.ok(details.includes('| Revenue | 120 |') && details.includes('Cost = 120') && details.includes('print(1)'));
});

test('plain answers and a single figure in a sentence stay as they are', () => {
  for (const text of ['Done. Growth is 3.8% a year.', 'Margin = 18.8% on these figures, which looks right.']) {
    assert.deepEqual(splitDetails(text), { said: text, details: '' });
  }
});

test('an answer that is only working is shown whole', () => {
  const text = '| a | b |\n|---|---|\n| 1 | 2 |';
  assert.deepEqual(splitDetails(text), { said: text, details: '' });
});

test('blank lines inside fenced code keep the block together', () => {
  const { said, details } = splitDetails('Here it is.\n\n```\na = 1\n\nb = 2\n```');
  assert.equal(said, 'Here it is.');
  assert.equal(details, '```\na = 1\n\nb = 2\n```');
});
