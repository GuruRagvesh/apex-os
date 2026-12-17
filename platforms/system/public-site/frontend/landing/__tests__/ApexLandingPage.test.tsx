import { act, render, screen, fireEvent, within } from '@testing-library/react';
import { ApexLandingPage } from '../../screens/ApexLandingPage';
import { NAV_LINKS } from '../content';
import { LandingThemeRoot } from '../LandingThemeRoot';
import { IntroWheel } from '../IntroWheel';
import { DoneCarousel } from '../DoneCarousel';
import { FollowOneDeal } from '../FollowOneDeal';
import { PALETTES } from '../theme';

jest.mock('next/link', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) =>
      React.createElement('a', { href, ...rest }, children),
  };
});

describe('ApexLandingPage', () => {
  it('renders the sections in the order of the top bar', () => {
    const { container } = render(<ApexLandingPage />);
    const ids = Array.from(container.querySelectorAll('section[id]')).map((s) => s.id);
    const order = ['intro', 'explore', 'deal', 'workspace', 'demo', 'contact'].map((id) => ids.indexOf(id));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it('has no team section and no link to one', () => {
    const { container } = render(<ApexLandingPage />);
    expect(container.querySelector('#team, a[href="#team"]')).toBeNull();
  });

  it('keeps every top-bar link pointing at a real anchor, plus Login and Open App', () => {
    const { container } = render(<ApexLandingPage />);
    for (const l of NAV_LINKS) {
      expect(container.querySelector(l.href)).not.toBeNull();
    }
    expect(screen.getAllByRole('link', { name: 'Login' })[0]).toHaveAttribute('href', '/login');
    expect(screen.getAllByRole('link', { name: 'Open App' })[0]).toHaveAttribute('href', '/dashboard');
  });

  it('has one call to action in the hero, and leaves Open App to the header', () => {
    const { container } = render(<ApexLandingPage />);
    const hero = within(container.querySelector<HTMLElement>('#intro')!);
    expect(hero.getAllByRole('link').map((a) => [a.textContent?.trim(), a.getAttribute('href')])).toEqual([['Request a walkthrough', '#contact']]);
    expect(within(screen.getByRole('banner')).getAllByRole('link', { name: 'Open App' }).length).toBeGreaterThan(0);
  });

  describe('explore', () => {
    const NAMES = ['Enquiry', 'Requirement', 'Project', 'Approval', 'Task', 'Leave', 'Analytics'];
    const move = (c: HTMLElement, name: string) => Array.from(c.querySelectorAll<HTMLElement>(`[data-move="${name}"]`));
    /** Which card stands at the front, and whether it is marked Done. */
    const front = (c: HTMLElement) => {
      const i = move(c, 'card').findIndex((card) => card.style.transform.endsWith('translateX(0%) scale(1)'));
      return [NAMES[i], move(c, 'badge')[i]?.style.opacity === '1'];
    };

    it('has the title and the seven features in order', () => {
      const { container } = render(<ApexLandingPage />);
      expect(screen.getByRole('heading', { name: 'Get it done with Apex.' })).toBeInTheDocument();
      const steps = within(container.querySelector<HTMLElement>('#explore')!).getAllByRole('listitem');
      expect(steps.map((l) => l.textContent)).toEqual(NAMES);
    });

    describe('the carousel', () => {
      beforeEach(() => jest.useFakeTimers());
      afterEach(() => jest.useRealTimers());
      const play = (seconds: number) => act(() => { jest.advanceTimersByTime(seconds * 1000); });
      const start = () => {
        const { container } = render(<DoneCarousel />);
        play(0.02); // comes into view
        return container;
      };

      it('brings each card to the front, marks it Done, and starts again', () => {
        const c = start();
        for (const name of [...NAMES, NAMES[0]]) {
          play(0.4);
          expect(front(c)).toEqual([name, false]);
          play(0.9);
          expect(front(c)).toEqual([name, true]);
          play(1.5);
        }
      });

      it('can be paused', () => {
        const c = start();
        play(1.4);
        fireEvent.click(screen.getByRole('button', { name: 'Pause animation' }));
        play(9);
        expect(front(c)).toEqual(['Enquiry', true]);
        fireEvent.click(screen.getByRole('button', { name: 'Play animation' }));
        play(2.8);
        expect(front(c)).toEqual(['Requirement', true]);
      });

      it('goes to the next or previous card on a swipe, and ignores a tap', () => {
        const c = start();
        const swipe = (by: number) => {
          const ring = screen.getByRole('img', { name: /seven features/ });
          fireEvent(ring, new MouseEvent('pointerdown', { bubbles: true, clientX: 200 }));
          fireEvent(ring, new MouseEvent('pointerup', { bubbles: true, clientX: 200 + by }));
          play(1);
          return front(c)[0];
        };
        expect(swipe(-90)).toBe('Requirement');
        expect(swipe(90)).toBe('Enquiry');
        expect(swipe(5)).toBe('Enquiry');
        play(1.5);
        expect(swipe(90)).toBe('Enquiry');
      });

      it('brings a card forward when its pill is pressed, and carries on from there', () => {
        const c = start();
        fireEvent.click(screen.getByRole('button', { name: 'Leave' }));
        play(2);
        expect(front(c)).toEqual(['Leave', true]);
        expect(screen.getByRole('button', { name: 'Leave' })).toHaveAttribute('aria-current', 'true');
        play(2.8);
        expect(front(c)).toEqual(['Analytics', true]);
      });
    });

    it('stands still with reduced motion, with the chosen card done', () => {
      document.documentElement.setAttribute('data-motion', 'reduce');
      try {
        const { container } = render(<DoneCarousel />);
        expect(front(container)).toEqual(['Enquiry', true]);
        expect(screen.queryByRole('button', { name: 'Pause animation' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Project' }));
        expect(front(container)).toEqual(['Project', true]);
      } finally {
        document.documentElement.removeAttribute('data-motion');
      }
    });
  });

  describe('follow one deal', () => {
    const NAMES = ['Enquiry', 'Requirement', 'Project', 'Ticket', 'Review', 'Approved', 'Delivered', 'Analytics'];
    const step = () => screen.getByText(/^Step \d of 8$/).textContent;

    it('has the title and the eight steps in order', () => {
      const { container } = render(<ApexLandingPage />);
      expect(screen.getByRole('heading', { name: 'Follow one deal. Never lose the thread.' })).toBeInTheDocument();
      const steps = container.querySelectorAll('#deal li button');
      expect(Array.from(steps, (b) => b.textContent)).toEqual(NAMES);
    });

    it('plays one scene after another and starts again', () => {
      const { container } = render(<FollowOneDeal />);
      for (let i = 1; i <= 8; i += 1) {
        expect(step()).toBe(`Step ${i} of 8`);
        expect(container.querySelector('img[src^="/brand/deal/"][data-on="true"]')).not.toBeNull();
        fireEvent.animationEnd(screen.getByTestId('timer'));
      }
      expect(step()).toBe('Step 1 of 8');
    });

    it('jumps to a step, and can be paused', () => {
      const { container } = render(<FollowOneDeal />);
      fireEvent.click(screen.getByRole('button', { name: 'Delivered' }));
      expect(step()).toBe('Step 7 of 8');
      expect(screen.getByRole('button', { name: 'Delivered' })).toHaveAttribute('aria-current', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Pause animation' }));
      expect((container.firstChild as HTMLElement).dataset.run).toBe('false');
    });

    it('does not play with reduced motion, but every step can still be opened', () => {
      document.documentElement.setAttribute('data-motion', 'reduce');
      try {
        render(<FollowOneDeal />);
        expect(screen.queryByTestId('timer')).toBeNull();
        expect(screen.queryByRole('button', { name: 'Pause animation' })).toBeNull();
        fireEvent.click(screen.getByRole('button', { name: 'Analytics' }));
        expect(screen.getByText('186')).toBeInTheDocument();
      } finally {
        document.documentElement.removeAttribute('data-motion');
      }
    });
  });

  describe('demos', () => {
    const card = (name: string) => screen.getByRole('button', { name: new RegExp(`^${name}: .*Try the demo$`) });

    it('has four cards and opens the demo of the one that is clicked', () => {
      render(<ApexLandingPage />);
      for (const name of ['Business', 'Workforce', 'Operations', 'Intelligence']) expect(card(name)).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();

      fireEvent.click(card('Operations'));
      expect(within(screen.getByRole('dialog')).getByRole('tab', { name: 'Operations' })).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(screen.getByRole('button', { name: /Move to In progress/ }));
      expect(within(screen.getByRole('dialog')).getByText('In progress')).toHaveAttribute('aria-current', 'step');
    });

    it('closes with Escape, the X, or a click beside it', () => {
      render(<ApexLandingPage />);
      for (const leave of [
        (d: HTMLElement) => fireEvent(d, new Event('cancel', { cancelable: true })), // what Escape sends
        () => fireEvent.click(screen.getByRole('button', { name: 'Close the demo' })),
        (d: HTMLElement) => fireEvent.click(d),
      ]) {
        fireEvent.click(card('Business'));
        leave(screen.getByRole('dialog'));
        expect(screen.queryByRole('dialog')).toBeNull();
        expect(document.documentElement.style.overflow).toBe('');
      }
    });

    it('plays every demo from the tabs inside', () => {
      render(<ApexLandingPage />);
      fireEvent.click(card('Business'));
      fireEvent.click(screen.getByRole('button', { name: 'Move Acme Corp to Qualified' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move Acme Corp to Proposal' }));
      fireEvent.click(screen.getByRole('button', { name: 'Move Acme Corp to Won' }));
      expect(screen.getByText('Acme Corp won. Ready to hand to delivery.')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('tab', { name: 'Workforce' }));
      fireEvent.click(screen.getByRole('button', { name: /Punch in/ }));
      expect(screen.getByText(/Punched in at 09:02/)).toBeInTheDocument();

      fireEvent.keyDown(screen.getByRole('tab', { name: 'Workforce' }), { key: 'ArrowLeft' });
      expect(screen.getByRole('tab', { name: 'Business' })).toHaveFocus();
      fireEvent.click(screen.getByRole('tab', { name: 'Intelligence' }));
      expect(screen.getByText('AI daily digest')).toBeInTheDocument();
    });
  });

  it('has a card for every role, which opens the demo that suits it', () => {
    render(<ApexLandingPage />);
    for (const [role, demo] of [['Founder', 'Intelligence'], ['Sales', 'Business'], ['HR', 'Workforce'], ['Employee', 'Workforce']]) {
      const card = screen.getByRole('button', { name: new RegExp(`^${role}: .*Try a Demo$`) });
      expect(within(card).getByText(`If you are in ${role}`)).toBeInTheDocument();
      fireEvent.click(card);
      expect(within(screen.getByRole('dialog')).getByRole('tab', { name: demo })).toHaveAttribute('aria-selected', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Close the demo' }));
    }
  });

  it('takes the country code from the Sales CRM list, India first', async () => {
    const { container } = render(<ApexLandingPage />);
    const dial = container.querySelector<HTMLInputElement>('input[name="dial"]')!;
    const phone = screen.getByLabelText(/Phone number/) as HTMLInputElement;
    expect(dial.value).toBe('+91');
    fireEvent.change(phone, { target: { value: '98765 43210' } });
    expect(phone.checkValidity()).toBe(true);
    fireEvent.change(phone, { target: { value: '98765' } });
    expect(phone.checkValidity()).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Country code: India +91' }));
    const search = screen.getByRole('textbox', { name: 'Search country or code' });
    await screen.findByRole('button', { name: /Germany/ });
    fireEvent.change(search, { target: { value: 'united k' } });
    fireEvent.keyDown(search, { key: 'Enter' });
    expect(dial.value).toBe('+44');
    expect(screen.queryByRole('textbox', { name: 'Search country or code' })).toBeNull();
  });

  it('asks for name, company, email and phone, and leaves team size and the note optional', () => {
    render(<ApexLandingPage />);
    const form = within(screen.getByRole('form', { name: 'Request a walkthrough' }));
    const fields = [...form.getAllByRole('textbox'), form.getByRole('combobox')] as HTMLInputElement[];
    expect(fields.map((f) => [f.name, f.required])).toEqual([
      ['name', true], ['lastName', true], ['email', true], ['phone', true], ['company', true], ['message', false], ['size', false],
    ]);
    const send = form.getByRole('button', { name: 'Request a walkthrough' });
    expect(send).toBeDisabled();
    fireEvent.click(form.getByRole('checkbox', { name: /I agree to Apex OS’s Privacy Policy/ }));
    expect(send).toBeEnabled();
    expect(form.getByRole('link', { name: 'Privacy Policy' })).toHaveAttribute('href', '/privacy');
    const phone = form.getByLabelText(/Phone number/) as HTMLInputElement;
    fireEvent.change(phone, { target: { value: 'call me' } });
    expect(phone.checkValidity()).toBe(false);
    fireEvent.change(phone, { target: { value: '98765-43210' } });
    expect(phone.checkValidity()).toBe(true);
  });

  it('is green by default, avatar included', () => {
    const { container } = render(<ApexLandingPage />);
    const root = container.querySelector<HTMLElement>('[data-landing-theme]')!;
    expect(root.dataset.landingTheme).toBe('green');
    expect(root.style.getPropertyValue('--apx-brand')).toBe(PALETTES.green.brand);
    expect(container.querySelectorAll('image[href^="/brand/avatar/green/"]')).toHaveLength(7);
  });

  it('switches the palette and the avatar together for blue', () => {
    const { container } = render(<LandingThemeRoot theme="blue"><IntroWheel /></LandingThemeRoot>);
    const root = container.querySelector<HTMLElement>('[data-landing-theme]')!;
    expect(root.style.getPropertyValue('--apx-brand')).toBe(PALETTES.blue.brand);
    expect(container.querySelectorAll('image[href^="/brand/avatar/blue/"]')).toHaveLength(7);
    expect(container.querySelector('image[href^="/brand/avatar/green/"]')).toBeNull();
  });

  it('lifts the card that the light on the wheel is passing, and the one under the mouse', () => {
    jest.useFakeTimers({ now: 0 });
    const { container } = render(<IntroWheel />);
    const lifted = () => [...container.querySelectorAll('.wheelCardOn')].map((b) => b.getAttribute('aria-label')!.split(':')[0]);
    const play = (ms: number) => act(() => { jest.advanceTimersByTime(ms); });
    const start = performance.now();
    play(1);
    const seen = [lifted()];
    for (let i = 0; i < 3; i++) { play(1500); seen.push(lifted()); }
    const all = ['Sales', 'Requirements', 'Projects', 'Tickets', 'Reports', 'People', 'Assets'];
    const first = Math.floor(start / 1500);
    expect(seen).toEqual([0, 1, 2, 3].map((n) => [all[(first + n) % 7]]));

    const assets = screen.getByRole('button', { name: /^Assets/ });
    fireEvent.pointerEnter(assets);
    play(4000);
    expect(lifted()).toEqual(['Assets']);
    jest.useRealTimers();
  });

  it('puts the seven wheel cards in order', () => {
    render(<ApexLandingPage />);
    const wheel = within(screen.getByRole('group', { name: 'What Apex connects' })).getAllByRole('button');
    expect(wheel.map((b) => b.getAttribute('aria-label')?.split(':')[0])).toEqual(['Sales', 'Requirements', 'Projects', 'Tickets', 'Reports', 'People', 'Assets']);
  });
});
