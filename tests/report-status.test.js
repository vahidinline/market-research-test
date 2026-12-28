import test from 'node:test';
import assert from 'node:assert/strict';
import { pauseMessage, progressMessage } from '../src/utils/reportStatus.js';
test('paused reports distinguish configuration from temporary waits', () => {
  assert.match(pauseMessage('هدف — درخواست از بودجه توکن دقیقه‌ای این مدل بزرگ‌تر است.'), /تنظیمات/);
  assert.match(pauseMessage('مهلت انتظار سهمیه پایان یافت'), /چند دقیقه/);
  assert.doesNotMatch(pauseMessage('Server operation failed.'), /Server|ذخیره شده/);
  assert.doesNotMatch(progressMessage('مرحله ۵: editorial:overview'), /editorial/);
});
