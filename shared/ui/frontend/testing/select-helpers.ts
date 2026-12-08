// Test helpers for the shared drop-down (`Select` / `SearchableSelect` from @apex/shared-ui), which replaced
// every native <select>. The control renders a `<button aria-haspopup="listbox">` trigger showing the chosen
// option's label; clicking it opens a `role="listbox"` of `role="option"` items.
//
//   chooseOption('Stage', 'Won');               // trigger by accessible name, option by label
//   chooseOption(trigger, /won/i);              // or pass the trigger element
//   expect(selectedLabel('Stage')).toBe('Won');
//   expect(optionLabels('Stage')).toEqual(['All', 'Won', 'Lost']);
import { fireEvent, screen, within } from '@testing-library/react';

type Name = string | RegExp;
type TriggerRef = HTMLElement | Name;

/** All drop-down triggers currently rendered (optionally inside a container). */
export function getAllSelects(container: HTMLElement = document.body): HTMLButtonElement[] {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="listbox"]'));
}

/** The drop-down trigger with this accessible name (aria-label, aria-labelledby or <label htmlFor>). */
export function getSelect(name: Name, container?: HTMLElement): HTMLButtonElement {
  const scope = container ? within(container) : screen;
  const matches = scope
    .getAllByRole('button', { name })
    .filter((el) => el.getAttribute('aria-haspopup') === 'listbox') as HTMLButtonElement[];
  if (matches.length === 0) throw new Error(`No drop-down trigger named ${String(name)}`);
  if (matches.length > 1) throw new Error(`${matches.length} drop-down triggers named ${String(name)}`);
  return matches[0];
}

export function querySelect(name: Name, container?: HTMLElement): HTMLButtonElement | null {
  const scope = container ? within(container) : screen;
  const matches = scope
    .queryAllByRole('button', { name })
    .filter((el) => el.getAttribute('aria-haspopup') === 'listbox') as HTMLButtonElement[];
  return matches[0] ?? null;
}

function resolve(ref: TriggerRef): HTMLButtonElement {
  return ref instanceof HTMLElement ? (ref as HTMLButtonElement) : getSelect(ref);
}

function listOf(trigger: HTMLElement): HTMLElement {
  const id = trigger.getAttribute('aria-controls');
  const list = id ? document.getElementById(id) : null;
  if (!list) throw new Error('Drop-down list did not open');
  return list;
}

/** Open the drop-down if it is closed; returns its listbox. */
export function openSelect(ref: TriggerRef): HTMLElement {
  const trigger = resolve(ref);
  if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
  return listOf(trigger);
}

function closeSelect(trigger: HTMLElement) {
  if (trigger.getAttribute('aria-expanded') === 'true') fireEvent.click(trigger);
}

/** Open the drop-down and click the option with this label. */
export function chooseOption(ref: TriggerRef, option: Name): void {
  const trigger = resolve(ref);
  const list = openSelect(trigger);
  fireEvent.click(within(list).getByRole('option', { name: option }));
}

/** Label of the option the trigger currently shows. */
export function selectedLabel(ref: TriggerRef): string {
  const trigger = resolve(ref);
  return (trigger.querySelector('span')?.textContent ?? trigger.textContent ?? '').trim();
}

function readOptions(ref: TriggerRef): HTMLElement[] {
  const trigger = resolve(ref);
  const wasOpen = trigger.getAttribute('aria-expanded') === 'true';
  const list = openSelect(trigger);
  const options = within(list).queryAllByRole('option');
  if (!wasOpen) closeSelect(trigger);
  return options;
}

/** Labels of every option in the drop-down (opens and closes it). */
export function optionLabels(ref: TriggerRef): string[] {
  return readOptions(ref).map((o) => (o.textContent ?? '').trim());
}

/** Options as { label, disabled, selected } (opens and closes it). */
export function optionStates(ref: TriggerRef): { label: string; disabled: boolean; selected: boolean }[] {
  return readOptions(ref).map((o) => ({
    label: (o.textContent ?? '').trim(),
    disabled: o.getAttribute('aria-disabled') === 'true',
    selected: o.getAttribute('aria-selected') === 'true',
  }));
}

/** Value held by a named drop-down's hidden form input (only when the control has a `name`). */
export function hiddenValue(name: string, container: HTMLElement = document.body): string | undefined {
  return container.querySelector<HTMLInputElement>(`input[type="hidden"][name="${name}"]`)?.value;
}

/** Labels of every option, leaving the list open. Safe inside waitFor (it only opens once, then reads), unlike
 *  optionLabels, whose open/close on every retry keeps waitFor's MutationObserver re-firing. */
export function openOptionLabels(ref: TriggerRef): string[] {
  return within(openSelect(ref)).queryAllByRole('option').map((o) => (o.textContent ?? '').trim());
}
