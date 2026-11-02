import { EventsGateway } from '../../src/modules/platform/gateway/events.gateway';

describe('EventsGateway.emitTicketCreated broadcast payload (P0)', () => {
  it('broadcasts only the ticket id, never title/description/department/user data', () => {
    const gateway = new EventsGateway({} as any, {} as any);
    const emit = jest.fn();
    gateway.server = { emit } as any;

    gateway.emitTicketCreated({
      id: 't-1',
      title: 'Secret title',
      description: 'Secret description',
      departmentId: 'd-1',
      department: { id: 'd-1', name: 'Finance' },
      createdBy: { id: 'u-1', firstName: 'Ann', lastName: 'Lee', email: 'ann@example.com' },
      assignedTo: { id: 'u-2', firstName: 'Bob', lastName: 'Ray', email: 'bob@example.com' },
    } as any);

    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith('ticket:created', { ticket: { id: 't-1' } });
    const serialized = JSON.stringify(emit.mock.calls[0][1]);
    for (const leak of ['Secret', 'Finance', 'example.com', 'Ann', 'Bob', 'd-1', 'u-1', 'u-2']) {
      expect(serialized).not.toContain(leak);
    }
  });
});
