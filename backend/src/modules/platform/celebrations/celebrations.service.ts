import { BadRequestException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { COMPANY_CRON_TIMEZONE } from '../../../common/constants/company-time.constants';
import { NotificationType } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { TVAService } from '../../../common/services/tva.service';
import { NotificationEventService } from '../../operations/notifications/notification-event.service';

type CelebrationKind = 'BIRTHDAY' | 'WORK_ANNIVERSARY';

type Person = {
  id: string;
  name: string;
  avatar: string | null;
  photoUrl: string | null;
  dateOfBirth: Date | null;
  joiningDate: Date | null;
  department: { name: string } | null;
};

/**
 * Card templates (files under frontend/public/celebration-cards). The birthday person's
 * card depends on the age they turn; only the card name leaves the server, never the age.
 */
const BIRTHDAY_CARDS_UNDER_35 = ['beige-blue', 'watercolour-floral'] as const;
const BIRTHDAY_CARDS_35_AND_UP = ['sage-gold', 'brown-typographic'] as const;
const ANNIVERSARY_CARDS = ['brown-watercolour', 'purple-floral'] as const;

/** Colours a colleague can pick for a personal card (drawn by the frontend). */
export const WISH_CARD_STYLES = ['beige', 'mint', 'amber', 'lilac'] as const;
export const WISH_MESSAGE_MAX = 200;

export type WishInput = { cardStyle?: string; message?: string };

function pick<T>(options: readonly T[], seed: string): T {
  let hash = 0;
  for (const ch of seed) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return options[hash % options.length];
}

@Injectable()
export class CelebrationsService {
  private readonly logger = new Logger(CelebrationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly tva: TVAService,
    private readonly notifications: NotificationEventService,
  ) {}

  private async activePeople(): Promise<Person[]> {
    return this.prisma.user.findMany({
      where: { isActive: true, isSystemAccount: false, OR: [{ dateOfBirth: { not: null } }, { joiningDate: { not: null } }] },
      select: {
        id: true, name: true, avatar: true, photoUrl: true, dateOfBirth: true, joiningDate: true,
        department: { select: { name: true } },
      },
      orderBy: { name: 'asc' },
    });
  }

  private dateOnly(businessDate: string) {
    return new Date(`${businessDate}T00:00:00.000Z`);
  }

  private sameDay(date: Date | null, month: number, day?: number) {
    return !!date && date.getUTCMonth() + 1 === month && (day == null || date.getUTCDate() === day);
  }

  private publicPerson(person: Person) {
    return {
      id: person.id,
      name: person.name.trim(),
      photoUrl: person.photoUrl || person.avatar || null,
      department: person.department?.name ?? null,
    };
  }

  private dedupeKey(kind: CelebrationKind, businessDate: string, celebrantId: string) {
    return kind === 'BIRTHDAY'
      ? `birthday-celebration:${businessDate}:${celebrantId}`
      : `work-anniversary:${businessDate}:${celebrantId}`;
  }

  /** Everyone celebrating on the company's business date: birthdays, then work anniversaries (1 year or more). */
  private async celebrationsOn(businessDate: string) {
    const [year, month, day] = businessDate.split('-').map(Number);
    const people = await this.activePeople();
    const birthdays = people.filter((person) => this.sameDay(person.dateOfBirth, month, day));
    const anniversaries = people
      .filter((person) => this.sameDay(person.joiningDate, month, day) && person.joiningDate!.getUTCFullYear() < year)
      .map((person) => ({ person, years: year - person.joiningDate!.getUTCFullYear() }));
    return { year, birthdays, anniversaries };
  }

  async today(viewerId: string) {
    const businessDate = this.tva.companyBusinessDate();
    const { year, birthdays, anniversaries } = await this.celebrationsOn(businessDate);

    for (const person of birthdays) {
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
        dedupeKey: this.dedupeKey('BIRTHDAY', businessDate, person.id),
      });
    }
    for (const { person, years } of anniversaries) {
      const name = person.name.trim();
      const isViewer = person.id === viewerId;
      const span = `${years} ${years === 1 ? 'year' : 'years'}`;
      await this.notifications.sendNotification(viewerId, 'workAnniversary', {
        title: isViewer ? `Happy work anniversary, ${name}!` : `${name}’s work anniversary is today`,
        message: isViewer
          ? `${span} with us today. Thank you for everything you bring to the team.`
          : `${name} completes ${span} with us today. Make their day with your warm wishes.`,
        type: NotificationType.INFO,
        link: '/dashboard',
        entityType: 'WORK_ANNIVERSARY',
        entityId: person.id,
        dedupeKey: this.dedupeKey('WORK_ANNIVERSARY', businessDate, person.id),
      });
    }

    const keys = [
      ...birthdays.map((person) => this.dedupeKey('BIRTHDAY', businessDate, person.id)),
      ...anniversaries.map(({ person }) => this.dedupeKey('WORK_ANNIVERSARY', businessDate, person.id)),
    ];
    const notifications = keys.length ? await this.prisma.notification.findMany({
      where: { userId: viewerId, dedupeKey: { in: keys } },
      select: { dedupeKey: true, isRead: true },
    }) : [];
    const readByKey = new Map(notifications.map((notification) => [notification.dedupeKey, notification.isRead]));
    // Never let the wish cards stop the birthday pop-up (e.g. a server whose cards table is not migrated yet).
    const sentCards = await this.prisma.celebrationWish.findMany({
      where: { senderId: viewerId, businessDate: this.dateOnly(businessDate) },
      select: { kind: true, celebrantId: true },
    }).catch((error: unknown) => {
      this.logger.warn(`Wish cards unavailable: ${error instanceof Error ? error.message : error}`);
      return [] as Array<{ kind: string; celebrantId: string }>;
    });
    const sent = new Set(sentCards.map((card) => `${card.kind}:${card.celebrantId}`));

    const birthdayEntries = birthdays.map((person) => {
      const isViewer = person.id === viewerId;
      const age = year - person.dateOfBirth!.getUTCFullYear();
      return {
        ...this.publicPerson(person),
        kind: 'BIRTHDAY' as const,
        isViewer,
        acknowledged: readByKey.get(this.dedupeKey('BIRTHDAY', businessDate, person.id)) === true,
        wishSent: sent.has(`BIRTHDAY:${person.id}`),
        // Only the birthday person's own card is chosen by age; others see the reminder card.
        card: isViewer ? pick(age >= 35 ? BIRTHDAY_CARDS_35_AND_UP : BIRTHDAY_CARDS_UNDER_35, `${person.id}:${year}`) : 'reminder',
      };
    });
    const anniversaryEntries = anniversaries.map(({ person, years }) => {
      const isViewer = person.id === viewerId;
      return {
        ...this.publicPerson(person),
        kind: 'WORK_ANNIVERSARY' as const,
        isViewer,
        years,
        acknowledged: readByKey.get(this.dedupeKey('WORK_ANNIVERSARY', businessDate, person.id)) === true,
        wishSent: sent.has(`WORK_ANNIVERSARY:${person.id}`),
        card: isViewer ? pick(ANNIVERSARY_CARDS, `${person.id}:${year}`) : 'reminder',
      };
    });

    return { businessDate, people: [...birthdayEntries, ...anniversaryEntries] };
  }

  async month(value: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '')) throw new BadRequestException('month must use YYYY-MM');
    const month = Number(value.slice(5, 7));
    const year = Number(value.slice(0, 4));
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const people = (await this.activePeople()).filter((person) => this.sameDay(person.dateOfBirth, month));
    return people
      .filter((person) => (person.dateOfBirth?.getUTCDate() ?? 0) <= lastDay)
      .map((person) => ({ date: `${value}-${String(person.dateOfBirth!.getUTCDate()).padStart(2, '0')}`, person: this.publicPerson(person) }));
  }

  /**
   * Work anniversaries in a month (YYYY-MM), for the Home calendar: people whose joining day falls in that month,
   * counted only from their first full year (never the year they joined). Same people and dates as the daily
   * anniversary pop-up; joining dates are calendar dates, so no time-zone shift applies.
   */
  async anniversaryMonth(value: string) {
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value ?? '')) throw new BadRequestException('month must use YYYY-MM');
    const month = Number(value.slice(5, 7));
    const year = Number(value.slice(0, 4));
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    return (await this.activePeople())
      .filter((person) => this.sameDay(person.joiningDate, month) && person.joiningDate!.getUTCFullYear() < year)
      .filter((person) => person.joiningDate!.getUTCDate() <= lastDay)
      .map((person) => ({
        date: `${value}-${String(person.joiningDate!.getUTCDate()).padStart(2, '0')}`,
        years: year - person.joiningDate!.getUTCFullYear(),
        person: this.publicPerson(person),
      }));
  }

  async acknowledge(viewerId: string, requestedIds: string[], kind: CelebrationKind = 'BIRTHDAY') {
    const ids = [...new Set(requestedIds.filter((id) => typeof id === 'string' && id.length > 0))].slice(0, 25);
    const businessDate = this.tva.companyBusinessDate();
    const { birthdays, anniversaries } = await this.celebrationsOn(businessDate);
    const todayIds = new Set(kind === 'BIRTHDAY' ? birthdays.map((person) => person.id) : anniversaries.map(({ person }) => person.id));
    const allowed = ids.filter((id) => todayIds.has(id));
    if (allowed.length) await this.prisma.notification.updateMany({
      where: { userId: viewerId, dedupeKey: { in: allowed.map((id) => this.dedupeKey(kind, businessDate, id)) } },
      data: { isRead: true },
    });
    return { acknowledged: allowed.length };
  }

  async sendWish(viewerId: string, celebrantId: string, kind: CelebrationKind = 'BIRTHDAY', input: WishInput = {}) {
    const businessDate = this.tva.companyBusinessDate();
    const { birthdays, anniversaries } = await this.celebrationsOn(businessDate);
    const celebrant = kind === 'BIRTHDAY'
      ? birthdays.find((person) => person.id === celebrantId)
      : anniversaries.find(({ person }) => person.id === celebrantId)?.person;
    if (!celebrant) {
      throw new BadRequestException(kind === 'BIRTHDAY' ? 'This person does not have a birthday today' : 'This person does not have a work anniversary today');
    }
    if (celebrant.id === viewerId) throw new BadRequestException('Your own card does not need a wish action');

    const sender = await this.prisma.user.findFirst({
      where: { id: viewerId, isActive: true, isSystemAccount: false },
      select: { name: true },
    });
    if (!sender) throw new BadRequestException('Active sender profile not found');
    const senderName = sender.name.trim();
    const celebrantName = celebrant.name.trim();

    const cardStyle = (WISH_CARD_STYLES as readonly string[]).includes(input.cardStyle ?? '') ? input.cardStyle! : WISH_CARD_STYLES[0];
    const typed = typeof input.message === 'string' ? input.message.replace(/\s+/g, ' ').trim() : '';
    if (typed.length > WISH_MESSAGE_MAX) throw new BadRequestException(`Keep your message to ${WISH_MESSAGE_MAX} characters`);
    // Same words as the frontend's defaultWish(); the card's heading already says "Happy birthday, <name>".
    const message = typed || (kind === 'BIRTHDAY' ? 'Wishing you a wonderful day and a brilliant year ahead!' : 'Thank you for everything you bring to the team!');

    const existing = await this.prisma.celebrationWish.findUnique({
      where: { kind_businessDate_celebrantId_senderId: { kind, businessDate: this.dateOnly(businessDate), celebrantId: celebrant.id, senderId: viewerId } },
      select: { id: true },
    });
    if (existing) throw new BadRequestException(`You already sent ${celebrantName} a card today`);
    const card = await this.prisma.celebrationWish.create({
      data: { kind, businessDate: this.dateOnly(businessDate), celebrantId: celebrant.id, senderId: viewerId, cardStyle, message },
      select: { id: true },
    });

    await this.notifications.sendNotification(celebrant.id, kind === 'BIRTHDAY' ? 'birthdayWish' : 'workAnniversary', {
      title: kind === 'BIRTHDAY' ? `${senderName} sent you a birthday card` : `${senderName} sent you a work anniversary card`,
      message: 'Open it to read their message.',
      type: NotificationType.INFO,
      link: '/dashboard?celebration-cards=open',
      entityType: kind === 'BIRTHDAY' ? 'BIRTHDAY_WISH' : 'WORK_ANNIVERSARY',
      entityId: card.id,
      dedupeKey: kind === 'BIRTHDAY'
        ? `birthday-wish:${businessDate}:${celebrant.id}:${viewerId}`
        : `work-anniversary-wish:${businessDate}:${celebrant.id}:${viewerId}`,
    });
    await this.prisma.notification.updateMany({
      where: { userId: viewerId, dedupeKey: this.dedupeKey(kind, businessDate, celebrant.id) },
      data: { isRead: true },
    });
    return { sent: true, id: card.id };
  }

  /**
   * Wish cards are kept for their celebration day only (owner, 15 Dec): just after midnight
   * company time, every card from an earlier day is deleted. myCards() also clears them, in case
   * the server was asleep at midnight.
   */
  @Cron('5 0 * * *', { name: 'celebration-cards-cleanup', timeZone: COMPANY_CRON_TIMEZONE })
  async deleteOldCards() {
    const today = this.dateOnly(this.tva.companyBusinessDate());
    const { count } = await this.prisma.celebrationWish.deleteMany({ where: { businessDate: { lt: today } } });
    if (count) this.logger.log(`Deleted ${count} wish card(s) from earlier days`);
    return { deleted: count };
  }

  /** Cards colleagues wrote to the viewer today. Only the person they are for can read them. */
  async myCards(viewerId: string) {
    const businessDate = this.tva.companyBusinessDate();
    await this.deleteOldCards().catch(() => undefined);
    const cards = await this.prisma.celebrationWish.findMany({
      where: { celebrantId: viewerId, businessDate: this.dateOnly(businessDate) },
      orderBy: { createdAt: 'asc' },
    });
    const senders = cards.length ? await this.prisma.user.findMany({
      where: { id: { in: [...new Set(cards.map((card) => card.senderId))] } },
      select: { id: true, name: true, avatar: true, photoUrl: true },
    }) : [];
    const byId = new Map(senders.map((sender) => [sender.id, sender]));
    return {
      businessDate,
      cards: cards.map((card) => {
        const sender = byId.get(card.senderId);
        return {
          id: card.id,
          kind: card.kind as CelebrationKind,
          cardStyle: card.cardStyle,
          message: card.message,
          sender: { id: card.senderId, name: sender?.name.trim() ?? 'A colleague', photoUrl: sender?.photoUrl || sender?.avatar || null },
          seen: !!card.seenAt,
          sentAt: card.createdAt.toISOString(),
        };
      }),
    };
  }

  async markCardsSeen(viewerId: string, requestedIds: string[]) {
    const ids = [...new Set((requestedIds ?? []).filter((id) => typeof id === 'string' && id.length > 0))].slice(0, 200);
    if (!ids.length) return { seen: 0 };
    const result = await this.prisma.celebrationWish.updateMany({
      where: { id: { in: ids }, celebrantId: viewerId, seenAt: null },
      data: { seenAt: new Date() },
    });
    return { seen: result.count };
  }
}
