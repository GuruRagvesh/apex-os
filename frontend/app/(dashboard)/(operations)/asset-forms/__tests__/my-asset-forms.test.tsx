// Two React copies in the repo: point the code under test at the root one. Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
/**
 * /asset-forms is the employee's own list again (it was turned into a redirect by #287).
 * Everyone sees their own forms whatever the switches; HR and admins also get a link to the
 * full record. Synthetic data only.
 */
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn() }, unwrap: (p: unknown) => p }));
import { render, screen, within } from '@testing-library/react';
import type { HrAccess } from '@/components/hr-management/hr-api';
import type { AssetForm } from '../../assets/asset-form-shared';
import { MyAssetFormsView, assetFormsRecordHref, groupMyForms } from '../my-asset-forms';

const form = (id: string, status: AssetForm['status'], extra: Partial<AssetForm> = {}): AssetForm => ({
  id, formCode: `AF-${id}`, purpose: 'ASSIGN', scope: 'SINGLE', status,
  sentAt: '2026-12-01T05:00:00.000Z', sentByName: 'Hana Example', recipientName: 'Asha Example',
  items: [], ...extra,
} as unknown as AssetForm);

const ALL_ON: HrAccess = { visible: true, scope: 'COMPANY', tabs: { people: true, attendance: true, assets: true }, selfService: { myAssets: true }, retireOldPages: true, retireInventory: true };
const MAIN_ONLY: HrAccess = { ...ALL_ON, tabs: { people: true, attendance: true, assets: false }, retireInventory: false };
const OFF: HrAccess = { visible: false, scope: 'NONE', tabs: { people: false, attendance: false, assets: false }, selfService: { myAssets: false }, retireOldPages: false, retireInventory: false };

describe('groupMyForms', () => {
  it('splits into waiting for me, signed (with HR) and history', () => {
    const groups = groupMyForms([
      form('1', 'SENT'), form('2', 'PRINTED'), form('3', 'SUBMITTED'), form('4', 'SIGNED_COPY_RECEIVED'),
      form('5', 'COMPLETED'), form('6', 'CANCELLED'),
    ]);
    expect(groups.waiting.map((f) => f.id)).toEqual(['1', '2']);
    expect(groups.signed.map((f) => f.id)).toEqual(['3', '4']);
    expect(groups.history.map((f) => f.id)).toEqual(['5', '6']);
  });
});

describe('assetFormsRecordHref (the link to every form, for HR and admins only)', () => {
  it.each([
    ['EMPLOYEE', false], ['INTERN', false], ['TEAM_LEAD', false], ['MANAGER', false],
  ])('%s without the HR flag gets no link, whatever the switches', (role, isHR) => {
    for (const access of [ALL_ON, MAIN_ONLY, OFF, undefined]) expect(assetFormsRecordHref(role, isHR, access)).toBeNull();
  });
  it.each([['ADMIN', false], ['SUPER_ADMIN', false], ['EMPLOYEE', true]])('%s (HR flag %s): HR Management Assets when Assets is on, else Inventory', (role, isHR) => {
    expect(assetFormsRecordHref(role, isHR, ALL_ON)).toBe('/analytics/hr/assets#requests');
    expect(assetFormsRecordHref(role, isHR, MAIN_ONLY)).toBe('/assets?tab=forms');
    expect(assetFormsRecordHref(role, isHR, OFF)).toBe('/assets?tab=forms');
    expect(assetFormsRecordHref(role, isHR, undefined)).toBe('/assets?tab=forms');
  });
});

describe('MyAssetFormsView', () => {
  it('shows the three groups with each form linking to its page', () => {
    render(<MyAssetFormsView forms={[form('1', 'SENT'), form('3', 'SUBMITTED'), form('5', 'COMPLETED')]} recordHref={null} />);
    const waiting = screen.getByRole('region', { name: /Waiting for you to sign/ });
    expect(within(waiting).getByRole('link', { name: /AF-1/ })).toHaveAttribute('href', '/asset-forms/1');
    const signed = screen.getByRole('region', { name: /Signed/ });
    expect(within(signed).getByRole('link', { name: /AF-3/ })).toHaveAttribute('href', '/asset-forms/3');
    const history = screen.getByRole('region', { name: /History/ });
    expect(within(history).getByRole('link', { name: /AF-5/ })).toHaveAttribute('href', '/asset-forms/5');
    expect(screen.getByText('1 waiting for you to sign')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /All asset forms/ })).not.toBeInTheDocument();
  });

  it('an empty group says so instead of disappearing silently', () => {
    render(<MyAssetFormsView forms={[form('5', 'COMPLETED')]} recordHref={null} />);
    expect(within(screen.getByRole('region', { name: /Waiting for you to sign/ })).getByText('Nothing waiting for you.')).toBeInTheDocument();
  });

  it('no forms at all: the empty state', () => {
    render(<MyAssetFormsView forms={[]} recordHref={null} />);
    expect(screen.getByText('No asset forms yet')).toBeInTheDocument();
  });

  it('HR and admins also get the link to every form', () => {
    render(<MyAssetFormsView forms={[]} recordHref="/analytics/hr/assets#requests" />);
    expect(screen.getByRole('link', { name: /All asset forms/ })).toHaveAttribute('href', '/analytics/hr/assets#requests');
  });

  it('loading and error states', () => {
    const { rerender } = render(<MyAssetFormsView forms={[]} recordHref={null} loading />);
    expect(screen.getByLabelText('Loading your asset forms')).toBeInTheDocument();
    const retry = jest.fn();
    rerender(<MyAssetFormsView forms={[]} recordHref={null} error onRetry={retry} />);
    screen.getByRole('button', { name: 'Try again' }).click();
    expect(retry).toHaveBeenCalled();
  });
});
