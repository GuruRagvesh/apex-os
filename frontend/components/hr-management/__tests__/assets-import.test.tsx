// Two React copies in the repo: point the code under test at the root one (same as attendance-views.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn(), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { api } from '@apex/shared-auth';
import { AssetsImportDialog, importFailure } from '../assets/assets-import-dialog';

const post = api.post as jest.Mock;
const withQuery = (ui: React.ReactElement) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);
const file = () => new File(['x'], 'assets.xlsx', { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
const pick = () => fireEvent.change(screen.getByLabelText('Asset workbook'), { target: { files: [file()] } });
const importButton = () => screen.getByRole('button', { name: 'Import data' }) as HTMLButtonElement;

// Synthetic sheet names and people only.
const READY = {
  canImport: true,
  sheets: [{ name: 'Master', category: 'ASSET MASTER SHEET', rows: 12 }, { name: 'Given out', category: 'ASSET ALLOCATION SHEET', rows: 9 }],
  ignoredSheets: ['Notes'],
  errorCount: 0,
  errors: [],
  assignments: { created: 2, updated: 1, closed: 0, unchanged: 6, statusChanged: 0, newAssets: [], checkWithHr: [], keptApexChanges: [], skippedAssets: [], namesNotInApex: { 'Test Person': 2 }, ambiguousNames: {}, changes: [], notes: [] },
};

beforeEach(() => jest.clearAllMocks());

describe('HR Assets: Import sheet', () => {
  it('checks the file on pick, says how each sheet was read, and lists sheets it skipped', async () => {
    post.mockResolvedValueOnce(READY);
    withQuery(<AssetsImportDialog onClose={() => undefined} onDone={() => undefined} />);
    expect(importButton().disabled).toBe(true);
    pick();
    await screen.findByText('Ready to import.');
    expect(post).toHaveBeenCalledWith('/assets/import/analyze', expect.any(FormData), expect.anything());
    expect(screen.getByText('read as Asset list')).toBeInTheDocument();
    expect(screen.getByText('read as Who has what')).toBeInTheDocument();
    expect(screen.getByText(/Sheets not read/)).toBeInTheDocument();
    expect(screen.getByText(/Names not in Apex/)).toBeInTheDocument();
    expect(importButton().disabled).toBe(false);
  });

  it('lists every problem, not only the first, and keeps Import off', async () => {
    post.mockResolvedValueOnce({ ...READY, canImport: false, errorCount: 2, errors: ['Master row 4: Asset ID is required.', 'Given out row 7: Employee Name is required.'], assignments: null });
    withQuery(<AssetsImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText(/2 problems to fix/);
    expect(screen.getByText('Master row 4: Asset ID is required.')).toBeInTheDocument();
    expect(screen.getByText('Given out row 7: Employee Name is required.')).toBeInTheDocument();
    expect(importButton().disabled).toBe(true);
  });

  it('imports and reports the record count', async () => {
    post.mockResolvedValueOnce(READY).mockResolvedValueOnce({ summary: { assets: 3, allocations: 2 } });
    const onDone = jest.fn();
    withQuery(<AssetsImportDialog onClose={() => undefined} onDone={onDone} />);
    pick();
    await screen.findByText('Ready to import.');
    fireEvent.click(importButton());
    // The window shows what was saved, and closes on Done.
    await screen.findByText('Import finished.');
    expect(screen.getByText('Assets saved')).toBeInTheDocument();
    expect(onDone).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    expect(onDone).toHaveBeenCalledWith('Imported 5 records');
    expect(post).toHaveBeenLastCalledWith('/assets/import', expect.any(FormData), expect.anything());
  });

  it('shows each change by asset and person in plain words, Check with HR first', async () => {
    const items = [
      { kind: 'CHECK', code: 'L-30', person: 'Test Person', text: 'Test Person left on 30 Sep 2026, but the sheet shows them still holding L-30.' },
      { kind: 'GIVEN', code: 'KB-09', person: 'Other Person', text: 'Given on 3 Nov 2026' },
      { kind: 'RETURNED', code: 'M-02', person: 'Other Person', text: 'Returned on 5 Nov 2026' },
      { kind: 'UPDATED', code: 'S-06', person: 'Other Person', text: 'Branch', fields: [{ label: 'Branch', before: 'Pune', after: 'Mumbai' }] },
      { kind: 'STATUS', code: 'L-55', person: null, text: 'Asset status', fields: [{ label: 'Status', before: 'Allocated', after: 'Available' }] },
    ];
    post.mockResolvedValueOnce({ ...READY, assignments: { ...READY.assignments, items, statusChanged: 1 } });
    withQuery(<AssetsImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('Ready to import.');
    expect(screen.getByText('Check with HR (1)')).toBeInTheDocument();
    expect(screen.getByText(/left on 30 Sep 2026/)).toBeInTheDocument();
    expect(screen.getByText('Given out (1)')).toBeInTheDocument();
    expect(screen.getByText('Returned (1)')).toBeInTheDocument();
    expect(screen.getByText('Details updated (1)')).toBeInTheDocument();
    expect(screen.getByText('Mumbai')).toBeInTheDocument();
    expect(screen.getByText('Asset status changed (1)')).toBeInTheDocument();
  });

  it('says plainly when the same file was imported before', async () => {
    post.mockResolvedValueOnce(READY).mockResolvedValueOnce({ alreadyImported: true, importedAt: '2026-12-08T10:00:00.000Z', importedByName: 'Test Admin', summary: { assets: 3 } });
    withQuery(<AssetsImportDialog onClose={() => undefined} onDone={() => undefined} />);
    pick();
    await screen.findByText('Ready to import.');
    fireEvent.click(importButton());
    await screen.findByText('This exact file was already imported on 8 Dec 2026 by Test Admin.');
    expect(screen.getByText(/Nothing was changed/)).toBeInTheDocument();
  });

  it('reads the server refusal shape', () => {
    expect(importFailure({ response: { data: { message: 'Nothing was imported.', errors: ['a', 'b'] } } })).toEqual({ message: 'Nothing was imported.', errors: ['a', 'b'] });
    expect(importFailure({ response: { data: { message: { message: 'Bad file', errors: ['c'] } } } })).toEqual({ message: 'Bad file', errors: ['c'] });
  });
});
