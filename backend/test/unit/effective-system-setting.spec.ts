import { effectiveSystemSetting } from '../../src/common/services/effective-system-setting';

describe('effective system settings', () => {
  it('uses the published rule effective on the requested workday', async () => {
    const db = {
      policyDocumentRevision: { findFirst: jest.fn().mockResolvedValue({ content: { config: { autoClose: true, autoCloseTime: '22:00' } } }) },
      appSetting: { findUnique: jest.fn() },
    };
    const day = new Date('2026-11-01T00:00:00.000Z');
    expect(await effectiveSystemSetting(db, 'workday_policy', day)).toMatchObject({ autoCloseTime: '22:00' });
    expect(db.policyDocumentRevision.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ policyKey: 'system-work-schedule', effectiveFrom: { lte: day } }),
    }));
    expect(db.appSetting.findUnique).not.toHaveBeenCalled();
  });

  it('falls back to the existing setting until a published version takes effect', async () => {
    const db = {
      policyDocumentRevision: { findFirst: jest.fn().mockResolvedValue(null) },
      appSetting: { findUnique: jest.fn().mockResolvedValue({ value: { URGENT: 4 } }) },
    };
    expect(await effectiveSystemSetting(db, 'sla')).toEqual({ URGENT: 4 });
    expect(db.appSetting.findUnique).toHaveBeenCalledWith({ where: { key: 'sla' } });
  });
});
