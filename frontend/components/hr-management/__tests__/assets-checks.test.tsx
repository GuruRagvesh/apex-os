// Two React copies in the repo: point the code under test at the root one (same as assets-import.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
jest.mock('@apex/shared-auth', () => ({ api: { get: jest.fn(), post: jest.fn().mockResolvedValue({}), patch: jest.fn() }, unwrap: (p: unknown) => p }));
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { AssetsChecks } from '../assets/assets-checks';
import { api } from '@apex/shared-auth';
import type { CheckList } from '../assets/assets-api';


const item = (over: object = {}) => ({ id: 'c1', source: 'AI', sheet: 'Asset Master Sheet', row: '221', assetCode: 'H-09', person: 'Swayam', text: 'Note beside the row: "damaged"', status: 'OPEN', closedByName: null, closedAt: null, createdAt: '2026-12-15T10:00:00Z', ...over });
const DATA = {
  open: [item(), item({ id: 'c2', source: 'APEX', sheet: 'Recharge Sheet', row: '92', assetCode: null, person: 'Mitali', text: 'Month "Oactober" is not a month name' })],
  closed: [item({ id: 'c3', status: 'DONE', closedByName: 'HR One', closedAt: '2026-12-15T11:00:00Z' })],
  openCodes: ['H-09'],
} as CheckList;

const show = (can = true, onOpenAsset = jest.fn(), onDone = jest.fn()) => {
  render(<QueryClientProvider client={new QueryClient()}><AssetsChecks data={DATA} can={can} onOpenAsset={onOpenAsset} onDone={onDone} /></QueryClientProvider>);
  return { onOpenAsset, onDone };
};

describe('Inventory: To check', () => {
  it('lists open items with the asset, person, what to check and the sheet row', () => {
    show();
    expect(screen.getByText('Note beside the row: "damaged"')).toBeInTheDocument();
    expect(screen.getByText('H-09')).toBeInTheDocument();
    expect(screen.getByText('row 221')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open (2)' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('Open asset goes to the register; items with no asset have no such button', () => {
    const { onOpenAsset } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Open H-09 in the register' }));
    expect(onOpenAsset).toHaveBeenCalledWith('H-09');
    expect(screen.getAllByRole('button', { name: /^Open .* in the register$/ })).toHaveLength(1);
  });

  it('Done closes the item on the server', async () => {
    const { onDone } = show();
    fireEvent.click(screen.getByRole('button', { name: 'Done: Note beside the row: "damaged"' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/asset-registry/checks/c1/status', { status: 'DONE' }));
    expect(onDone).toHaveBeenCalledWith('Marked done');
  });

  it('closed items show who closed them, and can be reopened', async () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: 'Closed (1)' }));
    expect(screen.getByText(/HR One/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reopen: Note beside the row: "damaged"' }));
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/asset-registry/checks/c3/status', { status: 'OPEN' }));
  });

  it('without the right to close, only Open asset is offered', () => {
    show(false);
    expect(screen.queryByRole('button', { name: /^Done:/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Not needed:/ })).not.toBeInTheDocument();
  });
});
