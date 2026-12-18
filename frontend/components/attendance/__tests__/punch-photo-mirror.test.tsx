// Two React copies in the repo: point the code under test at the root one (same as sidebar-render.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen, waitFor } from '@testing-library/react';

// Owner, 18 Dec 2026: photos saved before captures were stored as their mirrored preview showed them
// come with mirror: true and are flipped on screen only, so every photo looks as it did in the camera.
const photo = { url: 'https://signed.example/p', mirror: true };
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(async () => ({ data: photo })), post: jest.fn() }, unwrap: (p: any) => p.then((r: any) => r.data) }));

import { PunchPhoto } from '../PunchPhoto';
import { punchPhotoMirrorStyle } from '../punch-photo-api';

describe('punch photo mirroring', () => {
  it('flips only when the server says so', () => {
    expect(punchPhotoMirrorStyle(true)).toEqual({ transform: 'scaleX(-1)' });
    expect(punchPhotoMirrorStyle(false)).toBeUndefined();
    expect(punchPhotoMirrorStyle(undefined)).toBeUndefined();
  });

  it.each([[true, 'scaleX(-1)'], [false, '']])('PunchPhoto: mirror %s', async (mirror, transform) => {
    photo.mirror = mirror;
    render(<PunchPhoto evidenceId="ev-1" captured label="Punch in" />);
    const img = await screen.findByAltText('Punch in evidence');
    await waitFor(() => expect(img.style.transform).toBe(transform));
    expect(img.getAttribute('src')).toBe('https://signed.example/p');
  });
});
