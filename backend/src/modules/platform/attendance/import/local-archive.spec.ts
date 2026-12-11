import { mayImportWithoutArchive } from './local-archive';

const LOCAL = { APP_ENV: 'development', NODE_ENV: 'development', DATABASE_URL: 'postgresql://u:p@127.0.0.1:5432/db' };

describe('importing without the archive: own computer only', () => {
  it('is allowed on a developer computer with no vault', () => {
    expect(mayImportWithoutArchive({ ...LOCAL })).toBe(true);
    expect(mayImportWithoutArchive({ ...LOCAL, DATABASE_URL: 'postgresql://u:p@localhost/db' })).toBe(true);
  });

  it('is never allowed on staging or live, or when APP_ENV is missing', () => {
    expect(mayImportWithoutArchive({ ...LOCAL, APP_ENV: 'staging' })).toBe(false);
    expect(mayImportWithoutArchive({ ...LOCAL, APP_ENV: 'production' })).toBe(false);
    expect(mayImportWithoutArchive({ ...LOCAL, APP_ENV: '' })).toBe(false);
    expect(mayImportWithoutArchive({ ...LOCAL, NODE_ENV: 'production' })).toBe(false);
  });

  it('is never allowed against a database on another machine', () => {
    expect(mayImportWithoutArchive({ ...LOCAL, DATABASE_URL: 'postgresql://u:p@db.example.com:5432/db' })).toBe(false);
    expect(mayImportWithoutArchive({ ...LOCAL, DATABASE_URL: '' })).toBe(false);
  });

  it('is never allowed when any vault setting is present', () => {
    expect(mayImportWithoutArchive({ ...LOCAL, R2_BUCKET: 'apex' })).toBe(false);
  });
});
