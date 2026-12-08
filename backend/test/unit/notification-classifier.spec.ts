import { NotificationType } from '@prisma/client';
import { classifyNotification, NotificationCategory } from '../../src/modules/operations/notifications/notification-classifier';

describe('notification classifier', () => {
  it.each([
    ['workday auto-close', { eventKey: 'system', title: 'Workday auto-closed', type: NotificationType.WARNING }],
    ['profile approval', { eventKey: 'profileChangeReview', title: 'Personal information change waiting for approval', type: NotificationType.INFO }],
    ['department change request', { eventKey: 'system', title: 'Department move request to approve', type: NotificationType.INFO }],
    ['team change request', { eventKey: 'system', title: 'Team lead request to approve', type: NotificationType.INFO }],
    ['transfer review', { eventKey: 'transferReviewRequired', title: 'Scheduled transfer needs review', type: NotificationType.INFO }],
  ])('marks %s as important and urgent', (_name, input) => {
    expect(classifyNotification(input)).toBe(NotificationCategory.IMPORTANT_URGENT);
  });

  it('keeps routine ticket progress blue', () => {
    expect(classifyNotification({ eventKey: 'statusChanged', title: 'Ticket moved to In progress', entityType: 'TICKET', type: NotificationType.INFO }))
      .toBe(NotificationCategory.NOT_IMPORTANT_NOT_URGENT);
  });

  it('marks ticket assignment orange and workday reminders amber', () => {
    expect(classifyNotification({ eventKey: 'assignedTicket', title: 'Ticket assigned', type: NotificationType.INFO }))
      .toBe(NotificationCategory.IMPORTANT_NOT_URGENT);
    expect(classifyNotification({ eventKey: 'workdayEnd', title: 'End your workday', type: NotificationType.INFO }))
      .toBe(NotificationCategory.NOT_IMPORTANT_URGENT);
  });

  it('always classifies celebrations as purple', () => {
    expect(classifyNotification({ eventKey: 'birthdayCelebration', title: 'Birthday today', type: NotificationType.INFO }))
      .toBe(NotificationCategory.CELEBRATION);
  });
});
