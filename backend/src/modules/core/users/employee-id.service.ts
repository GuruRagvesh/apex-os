import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

/**
 * The company Employee ID (OWN0027 ...). It is the person's Employee ID across
 * Apex: profiles, assets and the asset workbook import match on it.
 *
 * HR, admins and super admin set or correct it; it must be OWN + 4 digits and
 * belong to nobody else. Every change is logged (EMPLOYEE_ID_CHANGED) with the
 * old value and the reason. People without one keep the automatic TE number
 * Apex gives at creation until HR sets their OWN ID.
 */
export const COMPANY_ID_PATTERN = /^OWN\d{4}$/;

export const normaliseCompanyId = (value: unknown): string | null => {
  const v = String(value ?? '').trim().toUpperCase().replace(/\s+/g, '');
  return v || null;
};

@Injectable()
export class EmployeeIdService {
  constructor(private readonly prisma: PrismaService) {}

  /** Throws unless `code` is a well-formed company ID that no other account holds. */
  async assertAvailable(db: any, code: string, exceptUserId?: string) {
    if (!COMPANY_ID_PATTERN.test(code)) throw new BadRequestException('Employee ID must be OWN followed by 4 digits, like OWN0027.');
    const holder = await db.user.findFirst({ where: { employeeId: code, ...(exceptUserId && { id: { not: exceptUserId } }) }, select: { name: true } });
    if (holder) throw new ConflictException(`${code} already belongs to ${holder.name.trim()}.`);
  }

  async change(actorId: string, userId: string, body: any) {
    const actor = await this.prisma.user.findUnique({ where: { id: actorId }, select: { id: true, name: true, isActive: true, isHR: true, role: { select: { name: true } } } });
    if (!actor?.isActive || !(actor.isHR || ['ADMIN', 'SUPER_ADMIN'].includes(actor.role?.name ?? ''))) {
      throw new ForbiddenException('Only HR and admins can change an Employee ID.');
    }
    const code = normaliseCompanyId(body?.employeeId);
    const reason = String(body?.reason ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);
    if (!code) throw new BadRequestException('Enter the Employee ID.');
    if (reason.length < 5) throw new BadRequestException('Add the reason for the change.');
    const target = await this.prisma.user.findUnique({ where: { id: userId }, select: { id: true, name: true, employeeId: true, isSystemAccount: true } });
    if (!target || target.isSystemAccount) throw new NotFoundException('User not found.');
    if (target.employeeId === code) return { employeeId: code, message: 'Nothing changed.' };

    return this.prisma.$transaction(async (tx) => {
      await this.assertAvailable(tx, code, userId);
      await tx.user.update({ where: { id: userId }, data: { employeeId: code } });
      await tx.operationalEvent.create({ data: {
        actorId: actor.id, entityType: 'User', entityId: userId, action: 'EMPLOYEE_ID_CHANGED',
        beforeValue: { employeeId: target.employeeId }, afterValue: { employeeId: code }, metadata: { reason },
      } });
      return { employeeId: code, message: `${target.name.trim()}'s Employee ID is now ${code}.` };
    });
  }
}
