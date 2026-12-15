import test from 'node:test';
import assert from 'node:assert/strict';
import { confidenceLevel, goalChange, howReached, runShort, whenRun } from '../src/lib/runInfo.ts';

const at = (y: number, m: number, d: number, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi);
const now = at(2026, 12, 15, 10, 30);

test('run time reads as today, yesterday, a date, or a date with the year', () => {
  assert.equal(whenRun(at(2026, 12, 15, 9, 5).toISOString(), now), 'Run today, 09:05');
  assert.equal(whenRun(at(2026, 12, 14, 19, 4).toISOString(), now), 'Run yesterday, 19:04');
  assert.equal(whenRun(at(2026, 12, 3, 8, 0).toISOString(), now), 'Run 3 Dec, 08:00');
  assert.equal(whenRun(at(2025, 3, 3, 8, 0).toISOString(), now), 'Run 3 Mar 2025');
  assert.equal(runShort(at(2026, 12, 15, 9, 5).toISOString(), now), 'Today, 09:05');
  assert.equal(runShort(at(2026, 12, 3, 8, 0).toISOString(), now), '3 Dec, 08:00');
});

test('a server time without a zone is read as UTC', () => {
  const utc = at(2026, 12, 15, 9, 5).toISOString();          // e.g. 2026-12-15T04:05:00.000Z
  assert.equal(whenRun(utc.replace('Z', ''), now), whenRun(utc, now));
  assert.equal(whenRun(utc.replace('Z', '+00:00'), now), whenRun(utc, now));
});

test('missing or broken times give nothing', () => {
  assert.equal(whenRun(null, now), null);
  assert.equal(whenRun('not a date', now), null);
  assert.equal(runShort(undefined, now), null);
});

test('goal change is in percentage points against the scenario before', () => {
  assert.equal(goalChange(0.12, 0.10, 3), 'Goal +2 pts vs S3');
  assert.equal(goalChange(0.06, 0.12, 5), 'Goal −6 pts vs S5');
  assert.equal(goalChange(0.105, 0.10, 1), 'Goal +0.5 pts vs S1');
  assert.equal(goalChange(0.11, 0.10, 1), 'Goal +1 pt vs S1');
  assert.equal(goalChange(0.12, 0.12, 4), 'Same goal as S4');
  // floating point: 0.12 - 0.1 is 0.019999…
  assert.equal(goalChange(0.12, 0.1, 2), 'Goal +2 pts vs S2');
  assert.equal(goalChange(0.12, null, null), null);
});

test('confidence is a word, never the score', () => {
  assert.equal(confidenceLevel(0.9), 'High');
  assert.equal(confidenceLevel(0.8), 'High');
  assert.equal(confidenceLevel(0.7), 'Medium');
  assert.equal(confidenceLevel(0.5), 'Low');
  assert.equal(confidenceLevel(null), null);
  assert.equal(confidenceLevel(undefined), null);
});

test('how the goal was reached uses the same numbers as the cards', () => {
  const wm = {
    growth_strategy: 'leader_led', status: 'converged', egr_target_percentage: '12.00%',
    optimization_result: { iterations: 580, final_egr_percentage: '11.99%' },
    world_model_tree: { original_total: 13005, final_total: 14569, target_egr_pct: '12.00%', final_egr_pct: '11.99%' },
  } as never;
  assert.equal(
    howReached(wm, { up: 15, down: 0, fixed: 3 }),
    'Started from a plan total of 13.0K. Using the leader-led strategy, 580 steps raised 15 cells, keeping 3 locked cells as they were. Ended at 14.6K, +11.99% against a goal of +12.0%.',
  );
  const short = { ...(wm as object), status: 'not_converged' } as never;
  assert.match(howReached(short, { up: 2, down: 1, fixed: 0 })!, /raised 2 cells and lowered 1\. Ended at .* short of a goal of \+12\.0%\.$/);
  assert.equal(howReached({ ...(wm as object), world_model_tree: null } as never, null), null);
});
