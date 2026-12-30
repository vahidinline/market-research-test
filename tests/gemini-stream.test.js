import test from 'node:test';
import assert from 'node:assert/strict';
import { joinGeminiStream } from '../server/providers.mjs';
const event = value => `data: ${JSON.stringify(value)}\r\n\r\n`;
const chunk = (text, finishReason, thought) => ({ candidates: [{ content: { parts: [{ text, ...(thought ? { thought } : {}) }] }, ...(finishReason ? { finishReason } : {}) }] });
test('streamed Gemini parts are joined in order with the final reason and usage', () => {
  const data = joinGeminiStream(event(chunk('فکر', null, true)) + event(chunk('{"a":')) + event({ ...chunk('"سلام"}', 'STOP'), usageMetadata: { totalTokenCount: 5 } }));
  assert.equal(data.candidates[0].content.parts.filter(part => !part.thought).map(part => part.text).join(''), '{"a":"سلام"}');
  assert.equal(data.candidates[0].finishReason, 'STOP');
  assert.equal(data.usageMetadata.totalTokenCount, 5);
});
test('a stream that stops early or is blocked is never treated as complete', () => {
  assert.equal(joinGeminiStream(event(chunk('{"a":')) + 'data: {"candidates":[{"fin').candidates[0].finishReason, undefined);
  assert.equal(joinGeminiStream(event({ promptFeedback: { blockReason: 'SAFETY' } })).promptFeedback.blockReason, 'SAFETY');
});
