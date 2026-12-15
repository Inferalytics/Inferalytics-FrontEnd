import test from 'node:test';
import assert from 'node:assert/strict';
import { bestScenario, scenarioLabel } from '../src/lib/scenarioRules.ts';
import { fmtNum } from '../src/components/v4/format.ts';

const s = (n: number, target: number, final: number, converged = true) => ({ scenario_number: n, egr_target: target, optimization_result: { final_egr: final, converged } }) as never;

test('when every goal is met the highest growth is best, the first one on a tie', () => {
  assert.equal(bestScenario([s(1, 1.1, 1.0999), s(2, 1.145, 1.1449), s(3, 1.06, 1.0599)])!.scenario_number, 2);
  assert.equal(bestScenario([s(5, 1.12, 1.1199), s(1, 1.12, 1.1199)])!.scenario_number, 1);
});
test('when one missed its goal the closest wins, unsolved ones never do', () => {
  assert.equal(bestScenario([s(1, 1.1, 1.0999), s(2, 1.3, 1.25)])!.scenario_number, 1);
  assert.equal(bestScenario([s(1, 1.1, 1.0999), s(2, 1.3, 1.3, false)])!.scenario_number, 1);
  assert.equal(bestScenario([s(2, 1.3, 1.2, false)]), null);
});
test('labels lose their repeated number, values round the same way everywhere', () => {
  assert.equal(scenarioLabel({ scenario_number: 2, scenario_label: 'Scenario 2 — Catch-Up 14.5%' }), 'Catch-Up 14.5%');
  assert.equal(scenarioLabel({ scenario_number: 4, scenario_label: null }), 'Scenario 4');
  assert.equal(fmtNum(866.1485487), fmtNum(866.15));
});
