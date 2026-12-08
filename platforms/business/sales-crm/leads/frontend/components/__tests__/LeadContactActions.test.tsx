import { fireEvent, screen, within } from '@testing-library/react';
import LeadContactActions from '../LeadContactActions';
import { emailComposeLinks, linkedinProfileLink, phoneForLink, whatsappLinks } from '../../api/contact-links';
import { makeLead, renderWithQuery } from '../../__tests__/test-utils';

describe('Contact links without automatic communication logging', () => {
  it('preserves exact international numbers and refuses protected, malformed and ambiguous WhatsApp numbers', () => {
    expect(phoneForLink('+44 (20) 1234-5678')).toBe('+442012345678');
    expect(phoneForLink('******')).toBeNull();
    expect(phoneForLink('javascript:12345678')).toBeNull();
    expect(whatsappLinks('9000000001')).toBeNull();
    expect(whatsappLinks('+919000000001')).toEqual({ mobile: 'https://wa.me/919000000001', web: 'https://web.whatsapp.com/send?phone=919000000001' });
  });
  it('encodes email recipients and rejects injected headers', () => {
    expect(emailComposeLinks('asha+crm@acme.test')?.gmail).toContain('to=asha%2Bcrm%40acme.test');
    expect(emailComposeLinks('asha@acme.test\r\nBcc:secret@evil.test')).toBeNull();
  });
  it('uses real LinkedIn profile URLs and refuses unsafe/external URLs', () => {
    expect(linkedinProfileLink('linkedin.com/in/asha')).toBe('https://linkedin.com/in/asha');
    expect(linkedinProfileLink('asha-rao')).toBe('https://www.linkedin.com/in/asha-rao');
    for (const url of ['javascript:alert(1)', 'https://linkedin.com.evil.test/in/asha', 'https://evil@linkedin.com/in/asha', 'data:text/html,test']) expect(linkedinProfileLink(url)).toBeNull();
  });
  it('keeps dial and LinkedIn as native anchors and offers three email applications', () => {
    renderWithQuery(<LeadContactActions lead={makeLead({ linkedin: 'https://www.linkedin.com/in/asha' })} canViewContact><span>Stage</span></LeadContactActions>);
    expect(screen.getByRole('link', { name: 'Call' })).toHaveAttribute('href', 'tel:+919000000001');
    expect(screen.getByRole('link', { name: 'Open lead LinkedIn profile' })).toHaveAttribute('target', '_blank');
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    // A compact dropdown inside the lead card, not a page-level dialog.
    expect(screen.queryByRole('dialog')).toBeNull();
    const menu = screen.getByRole('group', { name: 'Email options' });
    for (const label of ['Gmail', 'Outlook', 'Default email application']) expect(within(menu).getByRole('link', { name: label })).toBeInTheDocument();
    expect(within(menu).getByRole('link', { name: 'Gmail' })).toHaveFocus();
  });
  it('never exposes protected values through hrefs, attributes, dialogs or hidden markup', () => {
    const { container } = renderWithQuery(<LeadContactActions lead={makeLead({ phone: '+442012345678', email: 'secret@example.test', linkedin: 'https://linkedin.com/in/secret' })} canViewContact={false}><span>Stage</span></LeadContactActions>);
    expect(screen.queryByRole('link')).toBeNull();
    for (const value of ['442012345678', 'secret@example.test', 'linkedin.com/in/secret']) expect(container.innerHTML).not.toContain(value);
    for (const label of ['Call', 'Email', 'Message']) expect(screen.getByRole('button', { name: label })).toBeDisabled();
  });
  it('offers SMS, desktop WhatsApp and a copy/manual fallback, keeping logging separate', () => {
    renderWithQuery(<LeadContactActions lead={makeLead()} canViewContact><span>Stage</span></LeadContactActions>);
    fireEvent.click(screen.getByRole('button', { name: 'Message' }));
    expect(screen.getByRole('link', { name: 'Text message / SMS' })).toHaveAttribute('href', 'sms:+919000000001');
    expect(screen.getByRole('link', { name: 'WhatsApp Web' })).toHaveAttribute('href', 'https://web.whatsapp.com/send?phone=919000000001');
    expect(screen.getByRole('button', { name: 'Copy number' })).toBeInTheDocument();
  });
  it('falls back to a selectable number when the clipboard is unavailable', async () => {
    const clip = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: jest.fn().mockRejectedValue(new Error('denied')) } });
    try {
      renderWithQuery(<LeadContactActions lead={makeLead()} canViewContact><span>Stage</span></LeadContactActions>);
      fireEvent.click(screen.getByRole('button', { name: 'Message' }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy number' }));
      expect(await screen.findByLabelText('Phone number to copy')).toHaveValue('+919000000001');
    } finally { if (clip) Object.defineProperty(navigator, 'clipboard', clip); else delete (navigator as any).clipboard; }
  });
  it('closes when clicking outside the card', () => {
    renderWithQuery(<div><LeadContactActions lead={makeLead()} canViewContact><span>Stage</span></LeadContactActions><p>outside</p></div>);
    fireEvent.click(screen.getByRole('button', { name: 'Email' }));
    expect(screen.getByRole('group', { name: 'Email options' })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByText('outside'));
    expect(screen.queryByRole('group', { name: 'Email options' })).toBeNull();
  });
  it('lets the user choose the alternate number before handing off a call', () => {
    renderWithQuery(<LeadContactActions lead={makeLead({ alternateNumber: '+442012345678' })} canViewContact><span>Stage</span></LeadContactActions>);
    fireEvent.click(screen.getByRole('button', { name: 'Call' }));
    fireEvent.change(screen.getByLabelText('Phone number'), { target: { value: '+442012345678' } });
    expect(screen.getByRole('link', { name: 'Open phone application' })).toHaveAttribute('href', 'tel:+442012345678');
  });
  it('uses the WhatsApp universal link on a phone and keeps the explicit web fallback', () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'userAgent');
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: 'iPhone' });
    try {
      renderWithQuery(<LeadContactActions lead={makeLead()} canViewContact><span>Stage</span></LeadContactActions>);
      fireEvent.click(screen.getByRole('button', { name: 'Message' }));
      expect(screen.getByRole('link', { name: 'WhatsApp' })).toHaveAttribute('href', 'https://wa.me/919000000001');
      expect(screen.getByRole('link', { name: 'Open WhatsApp Web instead' })).toBeInTheDocument();
    } finally { if (original) Object.defineProperty(navigator, 'userAgent', original); else delete (navigator as any).userAgent; }
  });
  it('closes the information chooser with Escape and restores keyboard focus', () => {
    renderWithQuery(<LeadContactActions lead={makeLead()} canViewContact><span>Stage</span></LeadContactActions>);
    const email = screen.getByRole('button', { name: 'Email' }); email.focus(); fireEvent.click(email);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('group', { name: 'Email options' })).toBeNull(); expect(email).toHaveFocus();
  });
});
