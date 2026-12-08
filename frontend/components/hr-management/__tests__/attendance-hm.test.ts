jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
import { hm } from '../attendance/attendance-ui';

// Staging check, 7 Dec 2026: the average showed "8h 60m" because minutes were rounded after the split.
describe('hm', () => {
  it('rounds the total first, so it never shows 60m', () => {
    expect(hm(8 * 60 + 59.6)).toBe('9h 00m');
    expect(hm(8 * 60 + 59.4)).toBe('8h 59m');
    expect(hm(65)).toBe('1h 05m');
  });
});
