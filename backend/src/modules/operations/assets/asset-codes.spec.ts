import { BadRequestException } from '@nestjs/common';
import { cleanPrefix, nextAssetCode, prefixOf, typePrefix } from './asset-codes';

const client = (codes: string[], type: any = null) => ({
  companyAsset: { findMany: jest.fn().mockResolvedValue(codes.map((assetCode) => ({ assetCode }))) },
  assetType: { findUnique: jest.fn().mockResolvedValue(type), findFirst: jest.fn().mockResolvedValue(type) },
}) as any;

describe('automatic Asset IDs', () => {
  it('gives the next number after the highest one for the prefix', async () => {
    await expect(nextAssetCode(client(['L-57', 'L-09', 'l-12']), 'L')).resolves.toBe('L-58');
  });

  it('ignores IDs of other prefixes that start with the same letters', async () => {
    await expect(nextAssetCode(client(['C-02', 'CPU-05', 'C-ABC']), 'C')).resolves.toBe('C-03');
  });

  it('starts a new prefix at 01 and keeps two digits', async () => {
    await expect(nextAssetCode(client([]), 'MOB')).resolves.toBe('MOB-01');
    await expect(nextAssetCode(client(['KB-06']), 'KB')).resolves.toBe('KB-07');
  });

  it('never reuses a number below the highest, even with gaps', async () => {
    await expect(nextAssetCode(client(['M-01', 'M-46']), 'M')).resolves.toBe('M-47');
  });

  it('reads and cleans prefixes', () => {
    expect(prefixOf('cpu-05')).toBe('CPU');
    expect(prefixOf('TEST')).toBeNull();
    expect(cleanPrefix(' s- ')).toBe('S');
    expect(cleanPrefix('')).toBeNull();
    expect(() => cleanPrefix('L1')).toThrow(BadRequestException);
  });

  it('finds the prefix of a type by id or name', async () => {
    await expect(typePrefix(client([], { codePrefix: 'S' }), { id: 'type-monitor' })).resolves.toBe('S');
    await expect(typePrefix(client([], null), { name: 'MOBILE' })).resolves.toBeNull();
    await expect(typePrefix(client([]), {})).resolves.toBeNull();
  });
});
