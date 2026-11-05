import '@testing-library/jest-dom';
import { webcrypto } from 'crypto';

// jsdom does not ship crypto.randomUUID, which idempotency keys use.
if (typeof globalThis.crypto === 'undefined' || typeof globalThis.crypto.randomUUID !== 'function') {
  Object.defineProperty(globalThis, 'crypto', { value: webcrypto, configurable: true });
}
