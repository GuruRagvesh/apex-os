'use client';

import { useEffect, useRef, useState } from 'react';
import type { CountryCodeOption } from '@apex/sales-crm-shared';
import { ChevronDown, Search } from 'lucide-react';
import { C } from './theme';

// The country list is the one Add Lead uses in the Sales CRM. It is fetched when the picker first
// opens, so the public page does not carry the CRM's shared code for visitors who never open it.
const INDIA: CountryCodeOption = { name: 'India', iso2: 'IN', dialCode: '+91', flag: '🇮🇳' };
const loadCountries = () => import('@apex/sales-crm-shared').then((m) => m.getCountryCodes());

/** Country picker, dial code and number in one box. Submits as `dial` and `phone`. */
/** A field on the glass form: clear enough to look like glass, white enough to read the text on. */
export const GLASS_FIELD = 'rgb(255 255 255 / 0.72)';

export function PhoneField() {
  const [country, setCountry] = useState(INDIA);
  const [list, setList] = useState<CountryCodeOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const number = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    const away = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('focusin', away);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('focusin', away); };
  }, [open]);

  const toggle = () => {
    setSearch('');
    setOpen(!open);
    if (!list) {
      setFailed(false);
      loadCountries().then(setList, () => setFailed(true));
    }
  };
  const pick = (c: CountryCodeOption) => { setCountry(c); setOpen(false); number.current?.focus(); };

  const q = search.trim().toLowerCase();
  const found = (list ?? []).filter((c) => c.name.toLowerCase().includes(q) || c.dialCode.includes(q));
  const indian = country.iso2 === 'IN';

  return (
    <div>
      <label htmlFor="contact-phone" className="mb-1.5 block text-sm font-semibold" style={{ color: C.ink }}>
        Phone number <span aria-hidden style={{ color: C.red }}>*</span>
      </label>
      <div
        ref={box}
        className="relative"
        onKeyDown={(e) => { if (e.key === 'Escape' && open) { setOpen(false); number.current?.focus(); } }}
      >
        <div className="flex items-stretch overflow-hidden rounded-full transition-shadow focus-within:ring-2 focus-within:ring-[color:var(--apx-brand)]" style={{ backgroundColor: GLASS_FIELD, border: `1px solid ${C.white}` }}>
          <button
            type="button" onClick={toggle} aria-haspopup="dialog" aria-expanded={open}
            aria-label={`Country code: ${country.name} ${country.dialCode}`}
            className="flex shrink-0 items-center gap-1.5 pl-4 pr-2.5 text-base leading-none outline-none focus-visible:underline"
            style={{ backgroundColor: C.field, borderRight: `1px solid ${C.line}`, color: C.ink }}
          >
            <span aria-hidden>{country.flag}</span>
            <ChevronDown size={14} aria-hidden style={{ color: C.inkSoft }} />
          </button>
          <span aria-hidden className="flex items-center pl-3 text-sm font-bold" style={{ color: C.ink }}>{country.dialCode}</span>
          <input type="hidden" name="dial" value={country.dialCode} />
          <input
            ref={number} id="contact-phone" name="phone" type="tel" required autoComplete="tel-national"
            pattern={`([\\(\\)\\-\\s]*[0-9]){${indian ? '10' : '6,14'}}[\\(\\)\\-\\s]*`}
            title={indian ? 'A 10 digit phone number, without the country code' : 'A phone number of 6 to 14 digits, without the country code'}
            placeholder={indian ? '10 digit number' : 'Phone number'}
            className="w-full min-w-0 bg-transparent py-3 pl-2 pr-4 text-sm text-[color:var(--apx-ink)] outline-none"
          />
        </div>

        {open && (
          <div role="dialog" aria-label="Choose a country code" className="absolute inset-x-0 top-full z-20 mt-2 overflow-hidden rounded-xl" style={{ backgroundColor: C.white, border: `1px solid ${C.line}`, boxShadow: C.cardShadow }}>
            <div className="flex items-center gap-2 px-4" style={{ borderBottom: `1px solid ${C.line}` }}>
              <Search size={15} aria-hidden style={{ color: C.inkSoft }} />
              <input
                type="text" autoFocus value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search country or code" placeholder="Search country or code" autoComplete="off"
                // Enter takes the first match; it must not send the form.
                onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); if (found[0]) pick(found[0]); } }}
                className="w-full min-w-0 bg-transparent py-3 text-sm text-[color:var(--apx-ink)] outline-none"
              />
            </div>
            <ul className="max-h-56 overflow-y-auto overscroll-contain py-1">
              {found.map((c) => (
                <li key={`${c.iso2}${c.dialCode}`}>
                  <button type="button" onClick={() => pick(c)} aria-current={c.iso2 === country.iso2 || undefined} className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm text-[color:var(--apx-ink)] outline-none hover:bg-[color:var(--apx-glass-on)] focus-visible:bg-[color:var(--apx-glass-on)]">
                    <span aria-hidden className="w-6 shrink-0">{c.flag}</span>
                    <span className="min-w-0 flex-1 truncate">{c.name}</span>
                    <span className="font-semibold">{c.dialCode}</span>
                  </button>
                </li>
              ))}
              {!found.length && (
                <li className="px-4 py-3 text-sm" style={{ color: C.inkSoft }}>
                  {failed ? 'The list did not load. Close this and try again.' : list ? 'No countries found' : 'Loading countries…'}
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
