/**
 * TechnoEdge Green in Apex Settings → Display & theme: a third theme card next to Light and Dark, stored per user
 * (apex-appearance:<userId>:palette), applied as html[data-palette="green"] with the light theme forced, set before first paint by the
 * anti-flash script, and cleared by choosing Light or Dark. Draft, preview, Apply and Cancel work as they do for theme and accent.
 */
// Two React copies exist in this repository (root 18, frontend/node_modules 19); see notification-bell.test.tsx.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { readFileSync } from 'fs';
import { join } from 'path';
import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTheme } from '@apex/shared-utilities/use-theme';
import { applyAppearanceForUser, resolvePalette } from '@apex/shared-utilities/appearance-preferences';

jest.mock('@apex/core-identity', () => ({ useAuthStore: () => ({ user: { id: 'u1', name: 'Asha', role: { name: 'EMPLOYEE' } } }) }));
jest.mock('../lib/api', () => ({ settingsApi: { getCompany: () => Promise.resolve({}) }, taskTypesApi: {} }));
jest.mock('@apex/core-identity/api', () => ({ authApi: {} }));
jest.mock('@apex/core-users/api', () => ({ usersApi: {} }));
jest.mock('@apex/core-organization-departments/api', () => ({ departmentsApi: {} }));
jest.mock('react-hot-toast', () => ({ __esModule: true, default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }) }));
jest.mock('../lib/push-notifications', () => ({ enablePushNotifications: jest.fn(), supportsPushNotifications: () => false }));
jest.mock('../components/workday/widget/WidgetAppearanceSetting', () => ({ WidgetAppearanceSetting: () => null }));
jest.mock('../components/settings/TeamLeadershipSection', () => ({ TeamLeadershipSection: () => null }));
jest.mock('../components/profile/AvailabilityControl', () => ({ AvailabilityControl: () => null }));
jest.mock('../components/settings/OrganizationHierarchySection', () => ({ OrganizationHierarchySection: () => null }));
jest.mock('../components/transitions/ComplianceSettings', () => ({ ComplianceSettings: () => null }));
jest.mock('../components/settings/MyPoliciesSection', () => ({ MyPoliciesSection: () => null }));
jest.mock('../components/settings/PolicyAdministrationSection', () => ({ PolicyAdministrationSection: () => null }));

const html = document.documentElement;
const key = (name: string) => `apex-appearance:u1:${name}`;

beforeEach(() => {
  localStorage.clear();
  html.removeAttribute('data-palette');
  html.setAttribute('data-theme', 'technoedge-light');
  window.matchMedia = jest.fn().mockImplementation(() => ({ matches: false, addEventListener: jest.fn(), removeEventListener: jest.fn() })) as any;
});

describe('palette preference', () => {
  it('only "green" is a palette; anything else is the default', () => {
    expect(resolvePalette('green')).toBe('green');
    expect(resolvePalette('purple')).toBe('default');
    expect(resolvePalette(null)).toBe('default');
  });

  it('setPalette("green") saves it per user, saves Light, and puts data-palette on <html> with the light theme', () => {
    localStorage.setItem(key('theme'), 'john-wick-dark');
    const { result } = renderHook(() => useTheme('u1'));
    expect(html.getAttribute('data-theme')).toBe('john-wick-dark');
    act(() => result.current.setPalette('green'));
    expect(localStorage.getItem(key('palette'))).toBe('green');
    expect(localStorage.getItem(key('theme'))).toBe('technoedge-light');
    expect(html.getAttribute('data-palette')).toBe('green');
    expect(html.getAttribute('data-theme')).toBe('technoedge-light');
    expect(result.current.palette).toBe('green');
  });

  it('persists: a fresh hook for the same user applies Green again; another user does not get it', () => {
    localStorage.setItem(key('palette'), 'green');
    const first = renderHook(() => useTheme('u1'));
    expect(first.result.current.palette).toBe('green');
    expect(html.getAttribute('data-palette')).toBe('green');
    first.unmount();
    renderHook(() => useTheme('u2'));
    expect(html.hasAttribute('data-palette')).toBe(false);
  });

  it('choosing Light or Dark clears the palette', () => {
    localStorage.setItem(key('palette'), 'green');
    const { result } = renderHook(() => useTheme('u1'));
    act(() => result.current.setTheme('john-wick-dark'));
    expect(localStorage.getItem(key('palette'))).toBeNull();
    expect(html.hasAttribute('data-palette')).toBe(false);
    expect(html.getAttribute('data-theme')).toBe('john-wick-dark');
  });

  it('company defaults keep the personal palette, and stay Light/Dark only', () => {
    localStorage.setItem(key('palette'), 'green');
    const { result } = renderHook(() => useTheme('u1'));
    act(() => result.current.setCompanyDefaults('john-wick-dark', 'violet'));
    expect(html.getAttribute('data-palette')).toBe('green');
    expect(html.getAttribute('data-theme')).toBe('technoedge-light');
    expect(localStorage.getItem('apex-company-theme')).toBe('john-wick-dark');
  });

  it('applyAppearanceForUser applies and removes the palette with the account', () => {
    localStorage.setItem(key('palette'), 'green');
    localStorage.setItem(key('theme'), 'john-wick-dark');
    applyAppearanceForUser('u1');
    expect(html.getAttribute('data-palette')).toBe('green');
    expect(html.getAttribute('data-theme')).toBe('technoedge-light');
    applyAppearanceForUser(null);
    expect(html.hasAttribute('data-palette')).toBe(false);
  });
});

describe('anti-flash script', () => {
  const source = readFileSync(join(__dirname, '..', 'app', 'layout.tsx'), 'utf8');
  const script = source.match(/__html: `([\s\S]*?)`,/)![1];
  const run = () => { new Function(script)(); };
  const signIn = () => localStorage.setItem('apex-auth', JSON.stringify({ state: { isAuthenticated: true, user: { id: 'u1' } } }));

  it('sets data-palette="green" and the light theme before paint, even over a saved Dark or Follow device', () => {
    signIn();
    localStorage.setItem(key('palette'), 'green');
    localStorage.setItem(key('theme'), 'system');
    window.matchMedia = jest.fn().mockImplementation(() => ({ matches: true })) as any;
    run();
    expect(html.getAttribute('data-palette')).toBe('green');
    expect(html.getAttribute('data-theme')).toBe('technoedge-light');
  });

  it('removes a stale attribute when the signed-in person has no palette, and leaves the theme as before', () => {
    signIn();
    html.setAttribute('data-palette', 'green');
    localStorage.setItem(key('theme'), 'john-wick-dark');
    run();
    expect(html.hasAttribute('data-palette')).toBe(false);
    expect(html.getAttribute('data-theme')).toBe('john-wick-dark');
  });
});

describe('Display & theme card', () => {
  async function openAppearance() {
    window.history.replaceState(null, '', '/settings?tab=appearance');
    const { SettingsCenter } = await import('../components/settings/SettingsCenter');
    render(<QueryClientProvider client={new QueryClient()}><SettingsCenter /></QueryClientProvider>);
    return screen.findByRole('button', { name: /TechnoEdge Green/ });
  }

  it('shows a third card next to Light and Dark; picking it previews Green, Apply saves it, Cancel puts back what was saved', async () => {
    const green = await openAppearance();
    expect(screen.getByRole('button', { name: /TechnoEdge Light/ })).toHaveAttribute('aria-pressed', 'true');
    expect(green).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(green);
    await waitFor(() => expect(green).toHaveAttribute('aria-pressed', 'true'));
    expect(screen.getByRole('button', { name: /TechnoEdge Light/ })).toHaveAttribute('aria-pressed', 'false');
    expect(html.getAttribute('data-palette')).toBe('green'); // preview
    expect(localStorage.getItem(key('palette'))).toBeNull(); // not saved yet

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(html.hasAttribute('data-palette')).toBe(false));
    expect(green).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(green);
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    await waitFor(() => expect(localStorage.getItem(key('palette'))).toBe('green'));
    expect(html.getAttribute('data-palette')).toBe('green');
    expect(html.getAttribute('data-theme')).toBe('technoedge-light');

    // Choosing Dark (and applying) clears Green.
    fireEvent.click(screen.getByRole('button', { name: /TechnoEdge Dark/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Apply changes' }));
    await waitFor(() => expect(localStorage.getItem(key('palette'))).toBeNull());
    expect(html.hasAttribute('data-palette')).toBe(false);
    expect(html.getAttribute('data-theme')).toBe('john-wick-dark');
  });
});
