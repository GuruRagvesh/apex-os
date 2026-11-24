import { stockLines } from './asset-stock';

describe('stock summary', () => {
  it('counts free, in use and in repair per type, one line for Laptop and LAPTOP, leaving out assets that left', () => {
    const lines = stockLines([
      { typeName: 'LAPTOP', status: 'AVAILABLE', count: 8 }, { typeName: 'LAPTOP', status: 'ALLOCATED', count: 20 },
      { typeName: 'Laptop', status: 'ALLOCATED', count: 8 }, { typeName: 'LAPTOP', status: 'RETURNED_TO_VENDOR', count: 21 },
      { typeName: 'MONITOR', status: 'IN_REPAIR', count: 1 }, { typeName: 'MONITOR', status: 'RESERVED', count: 2 }, { typeName: 'MONITOR', status: 'SCRAPPED', count: 1 },
      { typeName: 'MOBILE', status: 'SCRAPPED', count: 1 }, { typeName: null, status: 'AVAILABLE', count: 3 },
    ]);
    expect(lines).toEqual([
      { key: 'LAPTOP', label: 'Laptop', total: 36, available: 8, inUse: 28, inRepair: 0 },
      { key: 'MONITOR', label: 'Monitor', total: 3, available: 0, inUse: 2, inRepair: 1 },
    ]);
  });
});
