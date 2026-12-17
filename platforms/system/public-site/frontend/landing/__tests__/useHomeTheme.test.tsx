import { act, render, waitFor } from '@testing-library/react';

jest.mock('@apex/shared-auth', () => ({ API_BASE_URL: 'http://api.test/api' }));

import { LandingThemeRoot } from '../LandingThemeRoot';
import { IntroWheel } from '../IntroWheel';
import { PALETTES } from '../theme';

const fetchMock = jest.fn();
const answer = (theme: unknown, ok = true) => fetchMock.mockResolvedValue({ ok, json: async () => ({ theme }) });
const signIn = (choice?: string, isAuthenticated = true) => {
  localStorage.setItem('apex-auth', JSON.stringify({ state: { user: { id: 'u-1' }, isAuthenticated } }));
  if (choice) localStorage.setItem('apex-appearance:u-1:theme-choice', choice);
};
const show = () => {
  const { container } = render(<LandingThemeRoot><IntroWheel /></LandingThemeRoot>);
  return container.querySelector<HTMLElement>('[data-landing-theme]')!;
};
const settle = () => act(async () => { await Promise.resolve(); });

beforeEach(() => { localStorage.clear(); fetchMock.mockReset(); global.fetch = fetchMock as unknown as typeof fetch; });

it.each([['technoedge-light', 'blue'], ['technoedge-green', 'green']] as const)('a signed-in choice of %s shows %s without asking for the default', async (choice, theme) => {
  signIn(choice);
  answer(theme === 'blue' ? 'green' : 'blue');
  const root = show();
  await settle();
  expect(root.dataset.landingTheme).toBe(theme);
  expect(root.style.getPropertyValue('--apx-brand')).toBe(PALETTES[theme].brand);
  expect(root.querySelectorAll(`image[href^="/brand/avatar/${theme}/"]`)).toHaveLength(7);
  expect(fetchMock).not.toHaveBeenCalled();
});

it.each([
  ['a visitor', () => undefined],
  ['a signed-in person who has not picked a theme', () => signIn()],
  ['a signed-out person with an old choice', () => signIn('technoedge-light', false)],
])('%s sees the super admin default', async (_who, setup) => {
  setup();
  answer('blue');
  const root = show();
  expect(root.dataset.landingTheme).toBe('green'); // until it loads (green is the default, owner 17 Dec 2026)
  await waitFor(() => expect(root.dataset.landingTheme).toBe('blue'));
  expect(fetchMock).toHaveBeenCalledWith('http://api.test/api/public/home-theme', expect.anything());
});

it('shows dark when it is the default, but a person\'s own theme still wins', async () => {
  answer('dark');
  const root = show();
  await waitFor(() => expect(root.dataset.landingTheme).toBe('dark'));
  expect(root.style.getPropertyValue('--apx-page')).toBe(PALETTES.dark.page);
  expect(root.querySelectorAll('image[href^="/brand/avatar/dark/"]')).toHaveLength(7);
  signIn('technoedge-green');
  const own = show();
  await settle();
  expect(document.querySelectorAll('[data-landing-theme="green"]')).toHaveLength(1);
  expect(own).toBeTruthy();
});

it.each([
  ['the request fails', () => fetchMock.mockRejectedValue(new Error('offline'))],
  ['the server errors', () => answer('blue', false)],
  ['the answer is not a theme', () => answer('red')],
])('stays green when %s', async (_why, setup) => {
  setup();
  const root = show();
  await settle();
  expect(fetchMock).toHaveBeenCalled();
  expect(root.dataset.landingTheme).toBe('green');
});
