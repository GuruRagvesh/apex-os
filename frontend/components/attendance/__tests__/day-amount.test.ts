import { dayAmount } from '@apex/shared-utilities';

describe('dayAmount', () => {
  it.each([
    [0, '0'], [1, '1'], [0.5, '1/2'], [1 / 3, '1/3'], [5 / 6, '5/6'], [8 + 2 / 3, '8 2/3'], [-1.5, '-1 1/2'], [0.25, '0.25'], [null, '—'],
  ])('%s is %s', (days, text) => expect(dayAmount(days as number | null)).toBe(text));
});
