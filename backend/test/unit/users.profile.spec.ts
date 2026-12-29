import { TVAService } from '../../src/common/services/tva.service';
import { Test, TestingModule } from '@nestjs/testing';
import { UsersService } from '../../src/modules/core/users/users.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AccessPolicyService } from '../../src/common/services/access-policy.service';
import { EventLoggerService } from '../../src/common/services/event-logger.service';
import { EmailService } from '../../src/modules/platform/email/email.service';
import { BackupVaultService } from '../../src/modules/platform/backup-vault/backup-vault.service';

const mockPrisma = {
  user: {
    findUnique: jest.fn(),
    update: jest.fn(),
  },
  activityLog: {
    create: jest.fn(),
  },
};

const mockAccessPolicy = {
  isHrOrAdmin: jest.fn(),
  roleName: jest.fn(),
  canViewUser: jest.fn().mockResolvedValue(true),
  assertAllowed: jest.fn(),
  maskPayrollForSelf: jest.fn().mockImplementation((u) => u),
};

const mockEventLogger = { log: jest.fn().mockResolvedValue(undefined) };

describe('UsersService — Profile Update Scoping', () => {
  let service: UsersService;

  beforeEach(async () => {
    jest.clearAllMocks();
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        { provide: TVAService, useValue: { now: () => new Date(), companyTimezone: () => 'Asia/Kolkata', companyNow: () => new Date(), companyDayStart: () => new Date(), formatZoned: () => 'mock', companyDayEnd: () => new Date(), elapsedSeconds: () => 0 } },
        UsersService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: AccessPolicyService, useValue: mockAccessPolicy },
        { provide: EventLoggerService, useValue: mockEventLogger },
        // UsersService gained these two dependencies; without them the module
        // failed to compile and this ENTIRE suite never ran a single
        // assertion -- which is how the profile mass-assignment bug it was
        // written to catch reached production.
        { provide: EmailService, useValue: { sendMail: jest.fn() } },
        { provide: BackupVaultService, useValue: { save: jest.fn() } },
      ],
    }).compile();

    service = module.get<UsersService>(UsersService);
  });

  it('updates only database schema columns and strips relations/invalid fields', async () => {
    const requester = { id: 'admin1', role: { name: 'ADMIN' } };
    const targetUser = { id: 'user1', name: 'Original Name', roleId: 'emp' };

    mockPrisma.user.findUnique
      .mockResolvedValueOnce(requester)
      .mockResolvedValueOnce(targetUser);

    mockPrisma.user.update.mockResolvedValue({ id: 'user1', name: 'New Name' });

    // Request payload contains relation objects and invalid fields
    const dto = {
      name: 'New Name',
      role: { id: 'admin-role', name: 'ADMIN' },
      department: { id: 'it-dept' },
      invalidField: 'trash',
      joiningDate: '2026-06-01',
    };

    await service.updateProfile('admin1', 'user1', dto);

    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user1' },
      data: {
        name: 'New Name',
        joiningDate: new Date('2026-06-01'),
      },
      include: { role: true, department: true },
    });
  });

  it('HR sets probation and contract end dates as dates; an empty value clears them (owner, 9 Dec 2026)', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'hr1', isHR: true, role: { name: 'EMPLOYEE' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1' });
    mockPrisma.user.update.mockResolvedValue({ id: 'user1' });

    await service.updateProfile('hr1', 'user1', { probationEndsOn: '2027-01-15', contractEndsOn: '' });

    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user1' },
      data: { probationEndsOn: new Date('2027-01-15T00:00:00.000Z'), contractEndsOn: null },
      include: { role: true, department: true },
    });
  });

  it('rejects a probation or contract end date that is not a date', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'admin1', role: { name: 'ADMIN' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1' });
    await expect(service.updateProfile('admin1', 'user1', { contractEndsOn: 'soon' })).rejects.toThrow(/not a valid date/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('rejects an end date on or before the joining date (stored, or sent in the same save)', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'admin1', role: { name: 'ADMIN' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1', joiningDate: new Date('2026-06-01T00:00:00.000Z') });
    await expect(service.updateProfile('admin1', 'user1', { probationEndsOn: '2026-06-01' })).rejects.toThrow(/after the joining date/);

    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'admin1', role: { name: 'ADMIN' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1', joiningDate: new Date('2020-01-01T00:00:00.000Z') });
    await expect(service.updateProfile('admin1', 'user1', { joiningDate: '2027-02-01', contractEndsOn: '2027-01-31' })).rejects.toThrow(/after the joining date/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('HR records or clears a last working day, never before the joining date', async () => {
    const hr = { id: 'hr1', isHR: true, role: { name: 'EMPLOYEE' } };
    const target = { id: 'user1', name: 'User 1', joiningDate: new Date('2026-06-01T00:00:00.000Z') };
    mockPrisma.user.update.mockResolvedValue({ id: 'user1' });
    mockPrisma.user.findUnique.mockResolvedValueOnce(hr).mockResolvedValueOnce(target);
    await service.updateProfile('hr1', 'user1', { lastWorkingDate: '2026-11-16' });
    expect(mockPrisma.user.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { lastWorkingDate: new Date('2026-11-16T00:00:00.000Z') } }));
    mockPrisma.user.findUnique.mockResolvedValueOnce(hr).mockResolvedValueOnce(target);
    await service.updateProfile('hr1', 'user1', { lastWorkingDate: '' });
    expect(mockPrisma.user.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { lastWorkingDate: null } }));
    mockPrisma.user.findUnique.mockResolvedValueOnce(hr).mockResolvedValueOnce(target);
    await expect(service.updateProfile('hr1', 'user1', { lastWorkingDate: '2026-05-31' })).rejects.toThrow(/before the joining date/);
  });

  it('HR records the internship joining date, never after the joining date', async () => {
    const hr = { id: 'hr1', isHR: true, role: { name: 'EMPLOYEE' } };
    const target = { id: 'user1', name: 'User 1', joiningDate: new Date('2026-11-01T00:00:00.000Z') };
    mockPrisma.user.update.mockResolvedValue({ id: 'user1' });
    mockPrisma.user.findUnique.mockResolvedValueOnce(hr).mockResolvedValueOnce(target);
    await service.updateProfile('hr1', 'user1', { internshipStartedOn: '2026-04-13' });
    expect(mockPrisma.user.update).toHaveBeenLastCalledWith(expect.objectContaining({ data: { internshipStartedOn: new Date('2026-04-13T00:00:00.000Z') } }));
    mockPrisma.user.findUnique.mockResolvedValueOnce(hr).mockResolvedValueOnce(target);
    await expect(service.updateProfile('hr1', 'user1', { internshipStartedOn: '2026-11-02' })).rejects.toThrow(/Internship start date/);
  });

  it('accepts an end date after the joining date', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'admin1', role: { name: 'ADMIN' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1', joiningDate: new Date('2026-06-01T00:00:00.000Z') });
    mockPrisma.user.update.mockResolvedValue({ id: 'user1' });
    await service.updateProfile('admin1', 'user1', { probationEndsOn: '2026-12-01' });
    expect(mockPrisma.user.update).toHaveBeenCalled();
  });

  it('an employee cannot set their own probation or contract end date', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'user1', role: { name: 'EMPLOYEE' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1' });
    mockPrisma.user.update.mockResolvedValue({ id: 'user1' });
    await service.updateProfile('user1', 'user1', { probationEndsOn: '2030-01-01', contractEndsOn: '2030-01-01', name: 'Me' });
    expect(mockPrisma.user.update).toHaveBeenCalledWith({ where: { id: 'user1' }, data: { name: 'Me' }, include: { role: true, department: true } });
  });

  it('a manager who is not HR cannot set the dates for someone else', async () => {
    mockPrisma.user.findUnique
      .mockResolvedValueOnce({ id: 'mgr1', role: { name: 'MANAGER' } })
      .mockResolvedValueOnce({ id: 'user1', name: 'User 1' });
    await expect(service.updateProfile('mgr1', 'user1', { probationEndsOn: '2027-01-15' })).rejects.toThrow(/Not authorized/);
    expect(mockPrisma.user.update).not.toHaveBeenCalled();
  });

  it('allows self-updates only for allowed personal fields', async () => {
    const requester = { id: 'user1', role: { name: 'EMPLOYEE' } };
    const targetUser = { id: 'user1', name: 'User 1' };

    mockPrisma.user.findUnique
      .mockResolvedValueOnce(requester)
      .mockResolvedValueOnce(targetUser);

    mockPrisma.user.update.mockResolvedValue({ id: 'user1' });

    // User tries to change password and CTC
    const dto = {
      name: 'New Self Name',
      password: 'hacked-password',
      ctcAnnual: '1000000',
    };

    await service.updateProfile('user1', 'user1', dto);

    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user1' },
      data: {
        name: 'New Self Name',
      },
      include: { role: true, department: true },
    });
  });
});
