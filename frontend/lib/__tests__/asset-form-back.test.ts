/** @jest-environment jsdom */
import { assetFormBack, rememberAssetFormOrigin } from '../asset-form-back';

const openedFrom = (path: string, id = 'f1') => { window.history.replaceState(null, '', path); rememberAssetFormOrigin(id); window.history.replaceState(null, '', `/asset-forms/${id}`); };

describe('Back on an asset form', () => {
  beforeEach(() => window.sessionStorage.clear());

  it.each([
    ['/hrms?section=hr-approvals&view=assets', 'HR approvals'],
    ['/analytics/hr/assets?departmentId=d1#requests', 'Asset forms'],
    ['/analytics/hr/assets#register', 'Assets'],
    ['/tickets/t1', 'ticket'],
    ['/my-assets?tab=requests', 'Request to HR'],
  ])('HR who came from %s goes back to exactly there', (path, label) => {
    openedFrom(path);
    expect(assetFormBack('f1', true)).toEqual({ label, href: path });
  });

  it('opened from an email or alert, or after another form: the list the form belongs to', () => {
    expect(assetFormBack('f1', true)).toEqual({ label: 'Asset forms', href: '/analytics/hr/assets#requests' });
    expect(assetFormBack('f1', false)).toEqual({ label: 'Request to HR', href: '/asset-forms' });
    openedFrom('/hrms?section=hr-approvals&view=assets', 'other');
    expect(assetFormBack('f1', true).label).toBe('Asset forms');
  });

  it('an employee is never sent to an HR page', () => {
    openedFrom('/hrms?section=hr-approvals&view=assets');
    expect(assetFormBack('f1', false).label).toBe('Request to HR');
    openedFrom('/tickets/t1');
    expect(assetFormBack('f1', false)).toEqual({ label: 'ticket', href: '/tickets/t1' });
  });

  it('unreadable storage falls back', () => {
    window.sessionStorage.setItem('apex:asset-form-origin', '{oops');
    expect(assetFormBack('f1', true).label).toBe('Asset forms');
  });
});
