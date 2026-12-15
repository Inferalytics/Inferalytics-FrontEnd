import test from 'node:test';
import assert from 'node:assert/strict';
import { elapsedLabel, turnFailure } from '../src/lib/turnFailure.ts';

test('a failed answer says what happened to the message', () => {
  assert.match(turnFailure(new TypeError('Failed to fetch'), false, false), /offline, so this was not sent/);
  assert.match(turnFailure(new TypeError('Failed to fetch'), false, true), /could not be reached, so this was not sent/);
  assert.match(turnFailure(new TypeError('network error'), true, true), /connection was lost/);
  assert.match(turnFailure(Object.assign(new Error('Agent stream ended without a final response'), { response: { status: 200 } }), true, true), /connection was lost/);
  assert.match(turnFailure({ response: { status: 503 } }, true, true), /server had a problem/);
  assert.match(turnFailure({ response: { status: 401 } }, false, true), /Sign in again/);
  assert.equal(turnFailure({ response: { status: 422, data: { detail: 'Message too long' } } }, false, true), 'Message too long');
  assert.equal(turnFailure({ response: { status: 404 } }, false, true), 'The server did not accept this message.');
});

test('waiting time', () => { assert.equal(elapsedLabel(5400), '5s'); assert.equal(elapsedLabel(83000), '1m 23s'); });
