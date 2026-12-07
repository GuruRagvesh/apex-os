import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Inbox } from 'lucide-react';
import { EmptyState } from '../EmptyState';

// Proves the component-test tooling: JSX transform, jest-dom matchers,
// Testing Library, user-event and a lucide icon all work in this repository.
describe('component test tooling', () => {
  it('renders a Sales CRM shared component and finds it by role and text', () => {
    render(<EmptyState icon={Inbox} title="No leads yet" description="Create the first lead" />);
    expect(screen.getByRole('heading', { name: 'No leads yet' })).toBeInTheDocument();
    expect(screen.getByText('Create the first lead')).toBeVisible();
  });

  it('runs user-event interactions and the crypto polyfill', async () => {
    const onClick = jest.fn();
    render(<button onClick={onClick}>Press</button>);
    await userEvent.click(screen.getByRole('button', { name: 'Press' }));
    expect(onClick).toHaveBeenCalledTimes(1);
    expect(typeof crypto.randomUUID()).toBe('string');
  });
});
