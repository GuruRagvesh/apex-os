// Two React copies in the repo: point the code under test at the root one (same as my-assets.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen } from '@testing-library/react';
import { AttendanceCamera, MIRROR_PREVIEW_CLASS } from '../AttendanceCamera';

// Owner, 18 Dec 2026: the stored punch photo must look exactly like the mirrored live preview.
// capture() draws the frame mirrored, so the still shown after capture is that stored image
// and must not be flipped a second time; only the live video is flipped.
const cam: any = { status: 'ready', error: null, previewUrl: null as string | null, videoRef: { current: null }, start: jest.fn(), capture: jest.fn(), retake: jest.fn(), upload: jest.fn(), stop: jest.fn() };
jest.mock('../useAttendanceCamera', () => ({ useAttendanceCamera: () => cam }));

describe.each(['card', 'frame'] as const)('AttendanceCamera (%s): mirror', (layout) => {
  it('flips the live video', () => {
    cam.previewUrl = null; cam.status = 'ready';
    const { container } = render(<AttendanceCamera layout={layout} onCaptured={jest.fn()} />);
    expect(container.querySelector('video')?.className).toContain(MIRROR_PREVIEW_CLASS);
  });
  it('shows the captured still as stored, not flipped again', () => {
    cam.previewUrl = 'blob:photo'; cam.status = 'captured';
    render(<AttendanceCamera layout={layout} onCaptured={jest.fn()} />);
    expect(screen.getByAltText('Captured photo preview').className).not.toContain(MIRROR_PREVIEW_CLASS);
  });
});
