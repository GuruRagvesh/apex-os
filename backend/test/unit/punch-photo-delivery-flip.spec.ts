import { ConfigService } from '@nestjs/config';
import { PunchPhotoStorage } from '../../src/modules/platform/attendance/punch/punch-photo.storage';
import { punchPhotoDelivery } from '../../src/modules/platform/attendance/punch/punch-photo-mirror';

/**
 * Owner, 18 Dec 2026: photos saved before captures were stored as their mirrored preview showed them come
 * out of Cloudinary already flipped (a_hflip in the signed URL). The stored file is never changed, and a
 * URL minted without the flag (as the archive job does with its own factory) is unchanged.
 */
const storage = () => new PunchPhotoStorage({ get: (k: string) => ({ CLOUDINARY_CLOUD_NAME: 'demo-cloud', CLOUDINARY_API_KEY: 'k', CLOUDINARY_API_SECRET: 's' } as Record<string, string>)[k] } as unknown as ConfigService);
const key = 'cloudinary:authenticated:image:apex%2Fattendance%2Fpunch%2Fu1%2Fabc:jpg';

describe('punch photo delivery flip', () => {
  it('a flipped signed URL carries a_hflip; the default URL does not', () => {
    const s = storage();
    const flipped = s.signedUrl(key, 300, { flip: true });
    const plain = s.signedUrl(key);
    expect(flipped).toContain('a_hflip');
    expect(flipped).toContain('/authenticated/');
    expect(flipped).toMatch(/\/s--[^/]+--\//); // still signed
    expect(plain).not.toContain('a_hflip');
    expect(s.signedUrl(key, 300, { flip: false })).not.toContain('a_hflip');
  });

  it.each([
    ['cloudinary:authenticated:image:x:jpg', false, { key: 'cloudinary:authenticated:image:x:jpg', flipInUrl: true, mirror: false }],
    ['cloudinary:authenticated:image:x:jpg', true, { key: 'cloudinary:authenticated:image:x:jpg', flipInUrl: false, mirror: false }],
    ['local-private:a.jpg:image%2Fjpeg', false, { key: 'local-private:a.jpg:image%2Fjpeg', flipInUrl: false, mirror: true }],
    ['local-private:a.jpg:image%2Fjpeg', true, { key: 'local-private:a.jpg:image%2Fjpeg', flipInUrl: false, mirror: false }],
  ])('%s, capturedAsShown %s', (objectKey, capturedAsShown, expected) => {
    expect(punchPhotoDelivery(objectKey, { capturedAsShown })).toEqual(expected);
  });

  it('a flipped copy made by the script is shown as it is, never flipped again', () => {
    expect(punchPhotoDelivery('cloudinary:authenticated:image:orig:jpg', { capturedAsShown: false, displayObjectKey: 'cloudinary:authenticated:image:copy:jpg' }))
      .toEqual({ key: 'cloudinary:authenticated:image:copy:jpg', flipInUrl: false, mirror: false });
  });
});
