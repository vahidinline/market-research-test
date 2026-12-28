import test from 'node:test';
import assert from 'node:assert/strict';
import { isStorageQuotaError, storageErrorResponse } from '../server/storage-errors.mjs';

test('Atlas storage quota is reported without exposing cluster details', () => {
  const error = { code: 8000, message: 'you are over your space quota, using 513 MB of 512 MB. Writes are blocked' };
  assert.equal(isStorageQuotaError(error), true);
  assert.match(storageErrorResponse(error), /MongoDB Atlas/);
  assert.equal(isStorageQuotaError({ code: 8000, message: 'other Atlas error' }), false);
  assert.equal(storageErrorResponse(new Error('network failure')), null);
});
