// The repository has two React copies (root: 18, frontend/node_modules: 19); Testing Library uses the root one,
// so the code under test is pointed at it too (same as __tests__/notification-bell.test.tsx). Test-only.
jest.mock('react', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react')));
jest.mock('react/jsx-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-runtime')));
jest.mock('react/jsx-dev-runtime', () => jest.requireActual(require('path').join(__dirname, '..', '..', '..', '..', 'node_modules', 'react', 'jsx-dev-runtime')));
import { render, screen } from '@testing-library/react';
import { PeopleList } from '../people/people-list';
import { PEOPLE_DESIGN_FIXTURE } from '../people/people-design-fixture';

jest.mock('../people/people-api', () => ({ peopleApi: { downloadCsv: jest.fn() } }));

describe('PeopleList CSV button', () => {
  it('is shown when the server allows the download (HR and admins)', () => {
    render(<PeopleList data={{ ...PEOPLE_DESIGN_FIXTURE, canExportCsv: true }} filters={{}} />);
    expect(screen.getByRole('button', { name: /download the list as csv/i })).toBeInTheDocument();
  });

  it('is hidden for managers (the server sends canExportCsv false and refuses the file)', () => {
    render(<PeopleList data={{ ...PEOPLE_DESIGN_FIXTURE, scope: 'TEAM', canExportCsv: false }} filters={{}} />);
    expect(screen.queryByRole('button', { name: /download the list as csv/i })).not.toBeInTheDocument();
  });
});
