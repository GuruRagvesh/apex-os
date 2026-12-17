/**
 * New Lead and New Activity in the Apex quick add panel (owner, 17 Dec 2026): only people the server lets into the Sales CRM
 * see them, each one only with its own action.
 */
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import React from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';

const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => ({ userId }: { userId: string }) => <div role="dialog">activity for {userId}</div> }));

import { useCrmQuickAdd } from '../components/layout/use-crm-quick-add';
import { useSalesCrmAccess } from '@apex/sales-crm-shared/api';

function Panel({ userId }: { userId?: string }) {
  const { actions, dialog } = useCrmQuickAdd(userId);
  return <>{actions.map((a) => <button key={a.id} onClick={a.onSelect}>{a.label}</button>)}{dialog}</>;
}
const access = (actions: string[], patch: Record<string, unknown> = {}) => act(() => {
  useSalesCrmAccess.setState({ userId: 'u1', state: 'ready', entitlement: { hasWorkspaceAccess: true, actions } as any, ...patch });
});
const labels = () => screen.queryAllByRole('button').map((b) => b.textContent);
const ALL = ['leads.create', 'leads.view', 'leads.activity.create'];

beforeEach(() => { push.mockClear(); act(() => useSalesCrmAccess.getState().clear()); });

describe('useCrmQuickAdd', () => {
  it('offers both, in order, to a person with both actions', () => {
    access(ALL);
    render(<Panel userId="u1" />);
    expect(labels()).toEqual(['New Lead', 'New Activity']);
  });

  it.each([
    ['before the answer is known', ALL, { state: 'loading' }],
    ['without workspace access', ALL, { entitlement: { hasWorkspaceAccess: false, actions: ALL } }],
    ['when the answer is for another account', ALL, { userId: 'u2' }],
    ['without any of the actions', ['crm.workspace.open'], {}],
  ])('offers nothing %s', (_why, actions, patch) => {
    access(actions, patch);
    render(<Panel userId="u1" />);
    expect(labels()).toEqual([]);
  });

  it('offers each one only with its own action', () => {
    access(['leads.create']);
    render(<Panel userId="u1" />);
    expect(labels()).toEqual(['New Lead']);
    access(['leads.view', 'leads.activity.create']);
    expect(labels()).toEqual(['New Activity']);
  });

  it('New Lead opens the existing form; New Activity opens the pop-up, which goes when access goes', () => {
    access(ALL);
    render(<Panel userId="u1" />);
    fireEvent.click(screen.getByText('New Lead'));
    expect(push).toHaveBeenCalledWith('/sales-crm/leads?action=add');
    fireEvent.click(screen.getByText('New Activity'));
    expect(screen.getByRole('dialog')).toHaveTextContent('activity for u1');
    access([], { entitlement: null });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
