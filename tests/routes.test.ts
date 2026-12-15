import test from 'node:test';
import assert from 'node:assert/strict';
import { canonicalTab, viewPath, ROUTE } from '../src/lib/routes.ts';

test('every view is its own address', () => {
  for (const v of Object.keys(ROUTE)) assert.equal(canonicalTab(v), v);
});

test('old addresses open the view that replaced them', () => {
  assert.equal(canonicalTab('conversation'), 'table');
  assert.equal(canonicalTab('world-model'), 'results');
  assert.equal(canonicalTab('learning'), 'scenarios');
  assert.equal(canonicalTab('dimensions'), 'structure');
  assert.equal(canonicalTab('ips-engine'), 'optimiser');
  assert.equal(canonicalTab('batch'), 'records');
  assert.equal(canonicalTab('blueprint'), 'setup');
  assert.equal(canonicalTab(undefined), 'table');
  assert.equal(canonicalTab('nonsense'), null);
});

test('view addresses carry the workspace and extra parameters', () => {
  assert.equal(viewPath('results', 'abc'), '/dashboard/results?batch=abc');
  assert.equal(viewPath('scenarios', 'abc', { scenario: '2' }), '/dashboard/scenarios?batch=abc&scenario=2');
  assert.equal(viewPath('table'), '/dashboard/table');
});
