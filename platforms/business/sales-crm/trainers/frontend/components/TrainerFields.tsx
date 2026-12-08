"use client";

import { Select } from "@apex/shared-ui";
import type { CreateTrainerInput, TrainerAvailabilityValue, TrainerRecord } from "@apex/sales-crm-shared";
import { blankToUndefined, isEmail, listText, parseList } from "@apex/sales-crm-shared/lib/crm-format";
import TrainerField from "./TrainerField";
import { AVAILABILITY_OPTIONS, trainerName } from "../lib/trainer-view";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

/** Every trainer field as the form holds it: text, so a half-typed number never breaks the form. */
export type TrainerFormState = {
  fullName: string; email: string; phone: string; location: string; technologies: string; trainingTopics: string; certifications: string;
  education: string; experienceYears: string; trainingExperienceYears: string; dailyRate: string; availability: TrainerAvailabilityValue;
  deliveryModes: string; preferredLocations: string; availableFrom: string; previousClients: string;
};
export type TrainerFormErrors = Partial<Record<keyof TrainerFormState, string>>;

export const EMPTY_TRAINER_FORM: TrainerFormState = {
  fullName: "", email: "", phone: "", location: "", technologies: "", trainingTopics: "", certifications: "", education: "", experienceYears: "",
  trainingExperienceYears: "", dailyRate: "", availability: "AVAILABLE", deliveryModes: "", preferredLocations: "", availableFrom: "", previousClients: "",
};

export function trainerFormFromRecord(trainer: TrainerRecord): TrainerFormState {
  return {
    fullName: trainerName(trainer),
    email: trainer.email,
    phone: trainer.phone ?? "",
    location: trainer.location ?? "",
    technologies: listText(trainer.technologies),
    trainingTopics: listText(trainer.trainingTopics),
    certifications: listText(trainer.certifications),
    education: trainer.education ?? "",
    experienceYears: trainer.experienceYears === null ? "" : String(trainer.experienceYears),
    trainingExperienceYears: trainer.trainingExperienceYears === null ? "" : String(trainer.trainingExperienceYears),
    dailyRate: trainer.dailyRate ?? "",
    availability: trainer.availability,
    deliveryModes: listText(trainer.deliveryModes),
    preferredLocations: listText(trainer.preferredLocations),
    availableFrom: trainer.availableFrom ? trainer.availableFrom.slice(0, 10) : "",
    previousClients: listText(trainer.previousClients),
  };
}

const wholeNumber = (value: string) => /^\d{1,3}$/.test(value.trim());

export function validateTrainerForm(form: TrainerFormState): TrainerFormErrors {
  const found: TrainerFormErrors = {};
  if (!form.fullName.trim()) found.fullName = "Full name is required";
  if (!form.email.trim()) found.email = "Email is required";
  else if (!isEmail(form.email)) found.email = "Enter a valid email address";
  if (parseList(form.technologies).length === 0) found.technologies = "Add at least one technology";
  if (form.experienceYears.trim() && !wholeNumber(form.experienceYears)) found.experienceYears = "Enter whole years, such as 8";
  if (form.trainingExperienceYears.trim() && !wholeNumber(form.trainingExperienceYears)) found.trainingExperienceYears = "Enter whole years, such as 5";
  if (form.dailyRate.trim() && !(Number(form.dailyRate) >= 0)) found.dailyRate = "Enter an amount of zero or more";
  return found;
}

/** The create body: blanks omitted, lists cleaned, numbers as numbers. */
export function createPayloadFromForm(form: TrainerFormState): CreateTrainerInput {
  return {
    fullName: form.fullName.trim(),
    email: form.email.trim(),
    phone: blankToUndefined(form.phone),
    location: blankToUndefined(form.location),
    technologies: parseList(form.technologies),
    trainingTopics: parseList(form.trainingTopics),
    certifications: parseList(form.certifications),
    education: blankToUndefined(form.education),
    experienceYears: form.experienceYears.trim() ? Number(form.experienceYears) : undefined,
    trainingExperienceYears: form.trainingExperienceYears.trim() ? Number(form.trainingExperienceYears) : undefined,
    dailyRate: form.dailyRate.trim() ? Number(form.dailyRate) : undefined,
    availability: form.availability,
    deliveryModes: parseList(form.deliveryModes),
    preferredLocations: parseList(form.preferredLocations),
    availableFrom: blankToUndefined(form.availableFrom),
    previousClients: parseList(form.previousClients),
  };
}

/** Only what differs from the loaded record (the server cannot clear an optional text field, so a blank is not sent). */
export function changesFromForm(form: TrainerFormState, initial: TrainerFormState): Partial<CreateTrainerInput> {
  const changes: Record<string, unknown> = {};
  const differs = (key: keyof TrainerFormState) => form[key].trim() !== initial[key].trim();
  for (const key of ["fullName", "email"] as const) if (differs(key)) changes[key] = form[key].trim();
  for (const key of ["phone", "location", "education", "availableFrom"] as const) if (differs(key)) { const value = blankToUndefined(form[key]); if (value !== undefined) changes[key] = value; }
  for (const key of ["technologies", "trainingTopics", "certifications", "deliveryModes", "preferredLocations", "previousClients"] as const) if (differs(key)) changes[key] = parseList(form[key]);
  for (const key of ["experienceYears", "trainingExperienceYears", "dailyRate"] as const) if (differs(key) && form[key].trim()) changes[key] = Number(form[key]);
  if (form.availability !== initial.availability) changes.availability = form.availability;
  return changes as Partial<CreateTrainerInput>;
}

interface TrainerFieldsProps {
  idPrefix: string;
  form: TrainerFormState;
  errors: TrainerFormErrors;
  disabled: boolean;
  set: (key: keyof TrainerFormState, value: string) => void;
}

/** The fields shared by the create form and the edit dialog. */
export default function TrainerFields({ idPrefix, form, errors, disabled, set }: TrainerFieldsProps) {
  const id = (name: string) => `${idPrefix}-${name}`;
  return (
    <>
      <div className={ui["ui-form-grid"]}>
        <TrainerField id={id("name")} label="Full name" required error={errors.fullName}>
          {(props) => <input {...props} data-autofocus type="text" maxLength={200} value={form.fullName} onChange={(e) => set("fullName", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("email")} label="Email" required error={errors.email}>
          {(props) => <input {...props} type="email" maxLength={320} value={form.email} onChange={(e) => set("email", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("phone")} label="Phone number" error={errors.phone}>
          {(props) => <input {...props} type="tel" maxLength={50} value={form.phone} onChange={(e) => set("phone", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("location")} label="Location" error={errors.location}>
          {(props) => <input {...props} type="text" maxLength={150} value={form.location} onChange={(e) => set("location", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("availability")} label="Availability" required>
          {(props) => (
            <Select id={props.id} aria-invalid={props["aria-invalid"]} aria-describedby={props["aria-describedby"]} className="w-full" triggerClassName={ui["ui-select"]} value={form.availability} onChange={(e) => set("availability", e.target.value)} disabled={disabled}>
              {AVAILABILITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </Select>
          )}
        </TrainerField>
        <TrainerField id={id("available-from")} label="Available from" error={errors.availableFrom}>
          {(props) => <input {...props} type="date" value={form.availableFrom} onChange={(e) => set("availableFrom", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("experience")} label="Experience (years)" error={errors.experienceYears}>
          {(props) => <input {...props} type="number" min={0} max={99} inputMode="numeric" value={form.experienceYears} onChange={(e) => set("experienceYears", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("training-experience")} label="Training experience (years)" error={errors.trainingExperienceYears}>
          {(props) => <input {...props} type="number" min={0} max={99} inputMode="numeric" value={form.trainingExperienceYears} onChange={(e) => set("trainingExperienceYears", e.target.value)} disabled={disabled} />}
        </TrainerField>
        <TrainerField id={id("rate")} label="Daily rate (₹)" error={errors.dailyRate}>
          {(props) => <input {...props} type="number" min={0} step="0.01" inputMode="decimal" value={form.dailyRate} onChange={(e) => set("dailyRate", e.target.value)} disabled={disabled} />}
        </TrainerField>
      </div>
      <TrainerField id={id("technologies")} label="Technologies" required error={errors.technologies} hint="Separate with commas, for example Java, Spring">
        {(props) => <input {...props} type="text" value={form.technologies} onChange={(e) => set("technologies", e.target.value)} disabled={disabled} />}
      </TrainerField>
      <TrainerField id={id("topics")} label="Training topics" hint="Separate with commas">
        {(props) => <input {...props} type="text" value={form.trainingTopics} onChange={(e) => set("trainingTopics", e.target.value)} disabled={disabled} />}
      </TrainerField>
      <TrainerField id={id("certifications")} label="Certifications" hint="Separate with commas">
        {(props) => <input {...props} type="text" value={form.certifications} onChange={(e) => set("certifications", e.target.value)} disabled={disabled} />}
      </TrainerField>
      <TrainerField id={id("education")} label="Education">
        {(props) => <input {...props} type="text" maxLength={500} value={form.education} onChange={(e) => set("education", e.target.value)} disabled={disabled} />}
      </TrainerField>
      <TrainerField id={id("delivery")} label="Delivery modes" hint="For example Online, Classroom">
        {(props) => <input {...props} type="text" value={form.deliveryModes} onChange={(e) => set("deliveryModes", e.target.value)} disabled={disabled} />}
      </TrainerField>
      <TrainerField id={id("preferred")} label="Preferred locations" hint="Separate with commas">
        {(props) => <input {...props} type="text" value={form.preferredLocations} onChange={(e) => set("preferredLocations", e.target.value)} disabled={disabled} />}
      </TrainerField>
      <TrainerField id={id("previous")} label="Previous clients" hint="Separate with commas">
        {(props) => <input {...props} type="text" value={form.previousClients} onChange={(e) => set("previousClients", e.target.value)} disabled={disabled} />}
      </TrainerField>
    </>
  );
}
