// Owner, 9 Dec 2026: the Inventory "Check with HR" tile is red only when there is something to check.
import { inventoryTones } from '../inventory-tones';

describe('Inventory hero tones', () => {
  it('Check with HR is red when above 0', () => {
    expect(inventoryTones(2).CHECK.text).toBe('#B91C1C');
  });
  it.each([0, undefined])('Check with HR is neutral at %s', (n) => {
    const t = inventoryTones(n).CHECK;
    expect(t.label).toBe('Check with HR');
    expect(t.text).not.toBe('#B91C1C');
    expect(t.fill).toBe('#FFFFFF');
  });
  it('the other tiles do not change', () => {
    expect(inventoryTones(0).FREE).toEqual(inventoryTones(5).FREE);
  });
});
