import { Prisma } from '@prisma/client';

/**
 * Columns left out when code needs "the whole user row" for checks.
 *
 * - photoUrl holds the profile photo inline as a base64 data URI (up to about
 *   2.7 MB of text). Loading it on every authenticated request, socket event
 *   and scheduled job is what pushed the 512 MB staging server over its limit.
 * - password is the bcrypt hash; nothing that uses this select needs it.
 *
 * Code that shows a photo selects photoUrl itself.
 */
export const USER_ROW_EXCLUDED = ['photoUrl', 'password'] as const;

type KeptUserColumn = Exclude<Prisma.UserScalarFieldEnum, (typeof USER_ROW_EXCLUDED)[number]>;

/**
 * Every User column except USER_ROW_EXCLUDED, so callers that used to load
 * the whole row keep the same shape. `satisfies` makes a new User column fail
 * the typecheck here until someone decides whether it belongs.
 */
export const USER_ROW_SELECT = {
  id: true,
  email: true,
  name: true,
  avatar: true,
  isActive: true,
  roleId: true,
  departmentId: true,
  createdAt: true,
  updatedAt: true,
  mustChangePassword: true,
  isHR: true,
  currentStatus: true,
  availabilityStatus: true,
  availabilityExpiresAt: true,
  lastActiveAt: true,
  phone: true,
  legalName: true,
  personalEmail: true,
  dateOfBirth: true,
  gender: true,
  bloodGroup: true,
  currentAddress: true,
  permanentAddress: true,
  emergencyName: true,
  emergencyPhone: true,
  emergencyRelation: true,
  userLocation: true,
  employeeId: true,
  isAttendanceDataOperator: true,
  designation: true,
  employmentType: true,
  workMode: true,
  joiningDate: true,
  lastWorkingDate: true,
  probationEndsOn: true,
  contractEndsOn: true,
  internshipStartedOn: true,
  sessionsRevokedAt: true,
  accessEndsAt: true,
  isSystemAccount: true,
  organizationParticipation: true,
  probationPeriod: true,
  reportingManager: true,
  teamLeadName: true,
  workLocation: true,
  shiftTiming: true,
  ctcAnnual: true,
  basicSalary: true,
  salaryStructure: true,
  bankName: true,
  accountNumber: true,
  ifscCode: true,
  accountHolderName: true,
  paymentMode: true,
  panNumber: true,
  aadhaarNumber: true,
  uanNumber: true,
  pfApplicable: true,
  esicApplicable: true,
  professionalTax: true,
  taxRegime: true,
  verificationStatus: true,
  verifiedBy: true,
  verificationDate: true,
  hrNotes: true,
  bio: true,
  employmentState: true,
  scheduledActivationOn: true,
  passwordSetupRequired: true,
} as const satisfies Record<KeptUserColumn, true>;

/** USER_ROW_SELECT plus the role and department rows, the shape guards expect. */
export const USER_ROW_WITH_ROLE_AND_DEPARTMENT = {
  ...USER_ROW_SELECT,
  role: true,
  department: true,
} as const satisfies Prisma.UserSelect;
