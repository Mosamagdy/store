/**
 * Jest 30 does not inject the `jest` object into native ESM test modules (only
 * `describe`/`it`/`expect`), while `@types/jest` types it as a global. Bridging
 * it here keeps the suite on the repo's existing `jest.fn()` convention instead
 * of adding an `@jest/globals` import to every spec.
 */
import { jest } from '@jest/globals';

Object.defineProperty(globalThis, 'jest', {
  value: jest,
  writable: true,
  configurable: true,
});
