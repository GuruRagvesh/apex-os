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
