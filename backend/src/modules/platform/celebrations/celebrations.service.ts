import { BadRequestException, Injectable } from '@nestjs/common';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { NotificationEventService } from '../../operations/notifications/notification-event.service';

type BirthdayPerson = {
  id: string;
  name: string;
  avatar: string | null;
  photoUrl: string | null;
  dateOfBirth: Date | null;
  department: { name: string } | null;
};

@Injectable()
export class CelebrationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly notifications: NotificationEventService,
  ) {}

  private async activeBirthdays(): Promise<BirthdayPerson[]> {
    return this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false, dateOfBirth: { not: null } },
      select: {
        id: true, name: true, avatar: true, photoUrl: true, dateOfBirth: true,
        department: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  private matches(person: BirthdayPerson, month: number, day?: number) {
    const dob = person.dateOfBirth;
    return !!dob && dob.getUTCMonth() + 1 === month && (day == null || dob.getUTCDate() === day);
  }

  private publicPerson(person: BirthdayPerson) {
    return {
      id: person.id,
      name: person.name.trim(),
      photoUrl: person.photoUrl || person.avatar || null,
      department: person.department?.name ?? null,
    };
  }

  async today(viewerId: string) {
    const businessDate = this.tva.companyBusinessDate();
    const [, month, day] = businessDate.split('-').map(Number);
    const people = (await this.activeBirthdays()).filter((person) => this.matches(person, month, day));
    const dedupeKeyFor = (celebrantId: string) => `birthday-celebration:${businessDate}:${celebrantId}`;
    for (const person of people) {
      const name = person.name.trim();
      const isViewer = person.id === viewerId;
      await this.notifications.sendNotification(viewerId, 'birthdayCelebration', {
        title: isViewer ? `Happy birthday, ${name}!` : `${name}’s birthday is today`,
        message: isViewer
          ? 'Wishing you a day filled with good moments and a brilliant year ahead.'
          : `Make ${name}’s day a little brighter. Send a quick birthday wish.`,
        type: NotificationType.INFO,
        link: '/dashboard',
        entityType: 'BIRTHDAY_CELEBRATION',
        entityId: person.id,
        dedupeKey: dedupeKeyFor(person.id),
      });
    }

    const notifications = people.length ? await this.prisma.notification.findMany({
      where: { userId: viewerId, dedupeKey: { in: people.map((person) => dedupeKeyFor(person.id)) } },
      select: { dedupeKey: true, isRead: true },
    }) : [];
    const readByKey = new Map(notifications.map((notification) => [notification.dedupeKey, notification.isRead]));

    return {
      businessDate,
      people: people.map((person) => ({
        ...this.publicPerson(person),
        isViewer: person.id === viewerId,
        acknowledged: readByKey.get(dedupeKeyFor(person.id)) === true,
      })),
    };
  }

  async month(value: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '')) throw new BadRequestException('month must use YYYY-MM');
    const month = Number(value.slice(5, 7));
    const year = Number(value.slice(0, 4));
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const people = (await this.activeBirthdays()).filter((person) => this.matches(person, month));
    return people
      .filter((person) => (person.dateOfBirth?.getUTCDate() ?? 0) <= lastDay)
      .map((person) => ({ date: `${value}-${String(person.dateOfBirth!.getUTCDate()).padStart(2, '0')}`, person: this.publicPerson(person) }));
  }

  async acknowledge(viewerId: string, requestedIds: string[]) {
    const ids = [...new Set(requestedIds.filter((id) => typeof id === 'string' && id.length > 0))].slice(0, 25);
    const businessDate = this.tva.companyBusinessDate();
    const [, month, day] = businessDate.split('-').map(Number);
    const todayIds = new Set((await this.activeBirthdays()).filter((person) => this.matches(person, month, day)).map((person) => person.id));
    const allowed = ids.filter((id) => todayIds.has(id));
    if (allowed.length) await this.prisma.notification.updateMany({
      where: { userId: viewerId, dedupeKey: { in: allowed.map((id) => `birthday-celebration:${businessDate}:${id}`) } },
      data: { isRead: true },
    });
    return { acknowledged: allowed.length };
  }

  async sendWish(viewerId: string, celebrantId: string) {
    const businessDate = this.tva.companyBusinessDate();
    const [, month, day] = businessDate.split('-').map(Number);
    const people = (await this.activeBirthdays()).filter((person) => this.matches(person, month, day));
    const celebrant = people.find((person) => person.id === celebrantId);
    if (!celebrant) throw new BadRequestException('This person does not have a birthday today');
    if (celebrant.id === viewerId) throw new BadRequestException('Your personal birthday card does not need a wish action');

    const sender = await this.prisma.user.findFirst({
      where: { id: viewerId, isActive: true, isSystemAccount: false },
      select: { name: true },
    });
    if (!sender) throw new BadRequestException('Active sender profile not found');

    await this.notifications.sendNotification(celebrant.id, 'birthdayWish', {
      title: `A birthday wish from ${sender.name.trim()}`,
      message: `${sender.name.trim()} wished you a happy birthday.`,
      type: NotificationType.INFO,
      link: '/dashboard',
      entityType: 'BIRTHDAY_WISH',
      entityId: viewerId,
      dedupeKey: `birthday-wish:${businessDate}:${celebrant.id}:${viewerId}`,
    });
    await this.prisma.notification.updateMany({
      where: { userId: viewerId, dedupeKey: `birthday-celebration:${businessDate}:${celebrant.id}` },
      data: { isRead: true },
    });
    return { sent: true };
  }
}
