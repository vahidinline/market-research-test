import test from 'node:test';
import assert from 'node:assert/strict';
import { configuredOrigins, allowedOrigin } from '../server/origin.mjs';

test('configured origins normalize trailing slashes and default ports', () => {
  assert.deepEqual(configuredOrigins(' https://example.com:443/, https://other.example/ '),
    ['https://example.com', 'https://other.example']);
  assert.equal(allowedOrigin('https://example.com', 'http://internal:3000/api', 'https://example.com/'), true);
  assert.equal(allowedOrigin('https://evil.example', 'http://internal:3000/api', 'https://example.com/'), false);
  assert.equal(allowedOrigin('http://example.com', 'http://internal:3000/api', 'https://example.com/'), false);
});
test('missing configuration uses request origin and invalid configuration fails closed', () => {
  assert.equal(allowedOrigin('http://localhost:5173', 'http://localhost:5173/api', ''), true);
  assert.throws(() => configuredOrigins('not-a-url'));
  assert.throws(() => configuredOrigins('https://user:pass@example.com'));
});
