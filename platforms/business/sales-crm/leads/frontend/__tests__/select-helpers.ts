// Drop-down helpers for the Leads tests. Most CRM drop-downs are the shared Select (a button + listbox),
// but a few Leads controls are still native <select> elements (New Stage, the Leads filters, the lead
// panel's selects). These wrappers accept either kind, delegating to the shared helpers for the Select.
import { fireEvent } from "@testing-library/react";
import * as shared from "@apex/shared-ui/testing/select-helpers";

type Name = string | RegExp;
type Ref = HTMLElement | Name;

const isNative = (ref: Ref): ref is HTMLSelectElement => ref instanceof HTMLSelectElement;
const matches = (label: string, name: Name) => (typeof name === "string" ? label === name : name.test(label));
const nativeOptions = (el: HTMLSelectElement) => Array.from(el.options);

export function chooseOption(ref: Ref, option: Name): void {
  if (!isNative(ref)) return shared.chooseOption(ref, option);
  const match = nativeOptions(ref).find((o) => matches((o.textContent ?? "").trim(), option));
  if (!match) throw new Error(`No option ${String(option)}`);
  fireEvent.change(ref, { target: { value: match.value } });
}

export function optionLabels(ref: Ref): string[] {
  if (!isNative(ref)) return shared.optionLabels(ref);
  return nativeOptions(ref).map((o) => (o.textContent ?? "").trim());
}

export function selectedLabel(ref: Ref): string {
  if (!isNative(ref)) return shared.selectedLabel(ref);
  return (ref.selectedOptions[0]?.textContent ?? "").trim();
}

export function openOptionLabels(ref: Ref): string[] {
  if (!isNative(ref)) return shared.openOptionLabels(ref);
  return optionLabels(ref);
}

/** The drop-down named `name`: a shared Select trigger, or a native <select> whose label or shown option is `name`. */
export function getSelect(name: Name): HTMLButtonElement | HTMLSelectElement {
  const trigger = shared.querySelect(name);
  if (trigger) return trigger;
  const native = Array.from(document.querySelectorAll("select")).find((el) =>
    matches(selectedLabel(el), name) || Array.from(el.labels ?? []).some((l) => matches((l.textContent ?? "").trim(), name)) || matches(el.getAttribute("aria-label") ?? "", name));
  if (!native) throw new Error(`No drop-down named ${String(name)}`);
  return native;
}

// ── the shared multi-select (Owner, Stage and Source on the Leads page, 2026-12-09) ──

/** The multi-select trigger whose label is `label` (its accessible name is the label followed by the current summary). */
export function msTrigger(label: string): HTMLButtonElement {
  const trigger = Array.from(document.querySelectorAll<HTMLButtonElement>('button[aria-haspopup="true"][aria-labelledby]')).find((button) => {
    const labelId = (button.getAttribute("aria-labelledby") ?? "").split(" ")[0];
    return (document.getElementById(labelId)?.textContent ?? "").trim() === label;
  });
  if (!trigger) throw new Error(`No multi-select ${label}`);
  return trigger;
}

const panelOf = (trigger: HTMLButtonElement) => document.getElementById(trigger.getAttribute("aria-controls") ?? "") as HTMLElement;
const optionBoxes = (panel: HTMLElement) => Array.from(panel.querySelectorAll<HTMLInputElement>('input[type="checkbox"][value]'));

function withOpen<T>(label: string, read: (panel: HTMLElement) => T): T {
  const trigger = msTrigger(label);
  const wasOpen = trigger.getAttribute("aria-expanded") === "true";
  if (!wasOpen) fireEvent.click(trigger);
  const panel = panelOf(msTrigger(label));
  const out = read(panel);
  if (!wasOpen) fireEvent.click(Array.from(panel.querySelectorAll("button")).find((b) => b.textContent === "Done") as HTMLButtonElement);
  return out;
}

/** The option labels a multi-select offers (Select All excluded). */
export function msOptions(label: string): string[] {
  return withOpen(label, (panel) => optionBoxes(panel).map((box) => (box.closest("label")?.textContent ?? "").trim()));
}

/** The chosen values, comma separated; "" when everything is chosen (All). */
export function msSelected(label: string): string {
  return withOpen(label, (panel) => {
    const boxes = optionBoxes(panel);
    const checked = boxes.filter((box) => box.checked).map((box) => box.value);
    return checked.length === boxes.length ? "" : checked.join(",");
  });
}

/** Chooses exactly `values` (option values or labels); "" chooses All. */
export function msPick(label: string, ...values: string[]): void {
  withOpen(label, (panel) => {
    const all = Array.from(panel.querySelectorAll("label")).find((l) => (l.textContent ?? "").trim() === "Select All")?.querySelector("input") as HTMLInputElement;
    const wanted = values.filter(Boolean);
    if (!wanted.length) { if (!all.checked) fireEvent.click(all); return; }
    if (all.checked) fireEvent.click(all); // clears every box (held until one is ticked)
    for (const box of optionBoxes(panel)) if (box.checked) fireEvent.click(box);
    for (const value of wanted) {
      const box = optionBoxes(panel).find((b) => b.value === value || (b.closest("label")?.textContent ?? "").trim() === value);
      if (!box) throw new Error(`No option ${value} in ${label}`);
      fireEvent.click(box);
    }
  });
}
