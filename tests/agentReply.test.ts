import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanAgentReply, streamingText } from '../src/lib/agentReply.ts';
import { columnsOf } from '../src/lib/columns.ts';

test('working steps are not shown, the answer after them is', () => {
  const notes = 'THINK — The user wants a table with:\n• Periods: 2021 to 2024\n• Known values\n\n';
  assert.equal(streamingText(notes), '');
  assert.equal(streamingText('THI'), '');
  assert.equal(cleanAgentReply(`${notes}Here is your table.\n\n- Bikes\n- Locks`), 'Here is your table.\n\n- Bikes\n- Locks');
  assert.equal(cleanAgentReply('THINK → PLAN\nThe user has submitted settings:\n• EGR: 1.10\n\nThe model is built.'), 'The model is built.');
  assert.equal(cleanAgentReply('**PHASE 1 — THINK**\n\n1. look\n\nDone.'), 'Done.');
});

test('ordinary replies that start with such a word are untouched', () => {
  for (const s of ['Think of it as a plan.', 'Plan total is 13,040.', 'Planned growth: 5%', 'T']) assert.equal(cleanAgentReply(s), s);
  assert.equal(streamingText('Here'), 'Here');
  assert.equal(streamingText('**'), '');
  assert.equal(streamingText('Ready.\n\n**Base Ca'), 'Ready.\n\n**Base Ca**');
  assert.equal(streamingText('**Base Case*'), '**Base Case**');
  assert.equal(streamingText('**Base** is *'), '**Base** is');
});

test('a column per year does not push the label column back', () => {
  assert.deepEqual(columnsOf({ Product: 'Bikes', 2022: 2, 2021: 1 }), ['Product', '2021', '2022']);
});
