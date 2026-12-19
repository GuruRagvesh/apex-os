"use client";

import { useState } from "react";
import { LEAD_SOURCE_CHOICES, LINKEDIN_LEAD_SOURCE } from "../../shared/types/lead-sources";
import { BackButton, Select } from "@apex/shared-ui";
import { Lead, LeadStage, useAuth, getDefaultCountryCode, classifyCrmError } from "@apex/sales-crm-shared";
import DuplicatePhoneWarning, { useDuplicatePhoneCheck } from "./DuplicatePhoneWarning";
import CountryCodeSelect from "./CountryCodeSelect";
import CompanyAutocomplete from "./CompanyAutocomplete";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface LeadCreateProps {
  onCancel: () => void;
  /**
   * Saves the lead. The key is created once per form and reused on every retry, so a double click or a
   * retried request creates one lead. Rejects with the server's reason, which this form shows.
   */
  onSave: (lead: Lead, idempotencyKey: string) => Promise<void> | void;
  existingLeads: Lead[];
  /** LinkedIn entry: phone and email are optional, the LinkedIn ID or URL is required (server rule). */
  linkedinMode?: boolean;
}

// The fixed Lead Source list (2026-12-11). "Not specified" is a Leads filter choice only and is never offered here; "LinkedIn Lead" is
// set for every lead added through Add LinkedIn Lead.
// 2026-12-11: the whole fixed list on both forms; Add LinkedIn Lead opens with "LinkedIn Lead" ticked, and it can still be changed.
const LEAD_SOURCE_OPTIONS: readonly string[] = LEAD_SOURCE_CHOICES;
const SERVICE_INTEREST_OPTIONS = [
  "Corporate training",
  "Content Development",
  "E-Learning Solution",
  "AI and Automation service",
  "Other",
];
const GROUP_OWNER_OPTIONS = ["Sales Delivery", "Corporate Training"];
const LOCATION_SUGGESTIONS = Array.from(new Set([
  "Bengaluru, India",
  "Mumbai, India",
  "Pune, India",
  "Delhi, India",
  "Hyderabad, India",
  "Chennai, India",
  "Gurugram, India",
])).sort();

const normalizePhone = (value?: string) => value ? value.replace(/\D/g, "") : "";
const lastTen = (value: string) => value.length >= 10 ? value.slice(-10) : value;
const phoneKeys = (value?: string) => {
  const normalized = normalizePhone(value);
  return normalized ? [normalized] : [];
};
const sanitizeDigits = (value: string) => value.replace(/\D/g, "").slice(0, 10);

export default function LeadCreate({ onCancel, onSave, existingLeads, linkedinMode = false }: LeadCreateProps) {
  const { user } = useAuth();
  // One key per opened form: a retry of the same save is one lead, a new form is a new key.
  const [idempotencyKey] = useState(() => (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `lead-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`));
  const [saving, setSaving] = useState(false);
  // The server's answer is kept with the number it was asked about, so a later edit of the number never shows an old answer.
  const [phoneCheck, setPhoneCheck] = useState<{ phone: string; duplicate: boolean }>({ phone: "", duplicate: false });
  const [companyInfo, setCompanyInfo] = useState<{ companyName: string, companyId?: string }>({ companyName: "" });
  const [poc, setPoc] = useState("");
  const [email, setEmail] = useState("");
  const [phoneCountryCode, setPhoneCountryCode] = useState(getDefaultCountryCode());
  const [phone, setPhone] = useState("");
  const [alternateCountryCode, setAlternateCountryCode] = useState(getDefaultCountryCode());
  const [alternateNumber, setAlternateNumber] = useState("");

  const [linkedin, setLinkedin] = useState("");
  const [companySize, setCompanySize] = useState("");
  const [headquarters, setHeadquarters] = useState("");
  const [locations, setLocations] = useState("");
  const [designation, setDesignation] = useState("");
  const [website, setWebsite] = useState("");
  const [department, setDepartment] = useState("");
  const [industry, setIndustry] = useState("");
  const [technologies, setTechnologies] = useState("");
  const [groupOwner, setGroupOwner] = useState("");
  const [serviceInterest, setServiceInterest] = useState("");
  const [otherServiceInterest, setOtherServiceInterest] = useState("");
  const [leadSources, setLeadSources] = useState<string[]>(() => (linkedinMode ? [LINKEDIN_LEAD_SOURCE] : []));
  const [isSourceMenuOpen, setSourceMenuOpen] = useState(false);
  const [gender, setGender] = useState("");
  const [age, setAge] = useState("");
  const [branch, setBranch] = useState("");
  const [initialNotes, setInitialNotes] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const leadStage: LeadStage = "Created";
  const fullPhone = phone ? `${phoneCountryCode}${phone}` : "";
  const fullAlternateNumber = alternateNumber ? `${alternateCountryCode}${alternateNumber}` : "";
  const ownerDisplay = user ? user.name : "";

  const primaryLookup = useDuplicatePhoneCheck(fullPhone, phone.length === 10);
  const alternateLookup = useDuplicatePhoneCheck(fullAlternateNumber, alternateNumber.length === 10);
  const phoneDuplicate = primaryLookup.duplicate;
  // Owner 2026-12-19: a lead is unique by phone, e-mail and LinkedIn URL.
  const emailLookup = useDuplicatePhoneCheck(email.trim(), /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()), "email");
  const linkedinLookup = useDuplicatePhoneCheck(linkedin.trim(), linkedin.trim().length >= 3, "linkedin");

  const reminderClass = (value: string | string[]) => {
    const isMissing = Array.isArray(value) ? value.length === 0 : !value.trim();
    return isMissing ? styles["lead-input-reminder"] : "";
  };

  const handleSourceChange = (value: string) => {
    setLeadSources((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value]
    );
  };

  const handleCreate = async () => {
    if (saving) return;
    if (!user) {
      setErrorMsg("Authentication error: No valid user session found.");
      return;
    }

    if (linkedinMode) {
      if (!companyInfo.companyName.trim() || !poc.trim() || !linkedin.trim()) {
        setErrorMsg("Company name, POC and the LinkedIn ID or URL are compulsory for a LinkedIn lead.");
        return;
      }
    } else if (!companyInfo.companyName.trim() || !poc.trim() || !email.trim() || !phone.trim()) {
      setErrorMsg("Company name, POC, Email, and Phone are compulsory.");
      return;
    }

    if (phone && phone.length !== 10) {
      setErrorMsg("Phone number must contain exactly 10 digits.");
      return;
    }

    if (alternateNumber && alternateNumber.length !== 10) {
      setErrorMsg("Alternate phone number must contain exactly 10 digits.");
      return;
    }

    const submittedNumbers = [...phoneKeys(fullPhone), ...phoneKeys(fullAlternateNumber)];
    const duplicateLead = existingLeads.find((lead) => {
      const existingNumbers = [...phoneKeys(lead.phone), ...phoneKeys(lead.alternateNumber)];
      return submittedNumbers.some((submittedNumber) => existingNumbers.includes(submittedNumber));
    });

    if (duplicateLead) {
      setErrorMsg(`Repeated lead found: ${duplicateLead.company}. Phone or alternate phone already exists.`);
      return;
    }

    if (!companyInfo.companyId) {
        setErrorMsg("Please select or add a valid company from the suggestions.");
        return;
    }

    setErrorMsg("");

    const generateDeterministicId = (prefix: string) => {
      const sanitizedCompany = companyInfo.companyName.replace(/[^a-zA-Z0-9]/g, "").substring(0, 5) || "lead";
      const strVal = `${companyInfo.companyName}|${poc}|${email}|${fullPhone}`;
      let hash = 0;
      for (let i = 0; i < strVal.length; i++) {
        hash = (hash << 5) - hash + strVal.charCodeAt(i);
        hash |= 0;
      }
      return `${prefix}-${sanitizedCompany}-${Math.abs(hash)}`;
    };

    const finalServiceInterest = serviceInterest === "Other" ? otherServiceInterest : serviceInterest;

    const newLead: Lead = {
      id: generateDeterministicId("l"),
      leadOwner: user.id,
      company: companyInfo.companyName.trim(),
      companyId: companyInfo.companyId,
      poc: poc.trim(),
      email: email.trim(),
      phone: fullPhone,
      linkedin: linkedin.trim() || undefined,
      companySize: companySize.trim() || undefined,
      headquarters: headquarters.trim() || undefined,
      location: locations.trim(),
      designation: designation.trim(),
      website: website.trim() || undefined,
      department: department.trim() || undefined,
      industry: industry.trim() || undefined,
      technologies: technologies.split(",").map((technology) => technology.trim()).filter(Boolean),
      groupOwner: groupOwner || undefined,
      serviceInterest: finalServiceInterest?.trim() || undefined,
      leadSource: LEAD_SOURCE_OPTIONS.filter((option) => leadSources.includes(option)).join(", "),
      priority: "Medium",
      initialNotes: initialNotes.trim() || undefined,
      gender: gender.trim() || undefined,
      age: age ? parseInt(age, 10) : undefined,
      alternateNumber: fullAlternateNumber || undefined,
      branch: branch.trim() || undefined,
      leadStage,
      entryType: linkedinMode ? "LINKEDIN" : "STANDARD",
      activities: [{
        id: generateDeterministicId("a"),
        dateTime: new Date().toISOString(),
        activityType: "Created",
        comment: initialNotes.trim() || "New lead created.",
        stage: leadStage,
        createdBy: user.id,
      }],
      followups: [],
      requirements: [],
      deals: [],
    };

    setSaving(true);
    try {
      await onSave(newLead, idempotencyKey);
    } catch (error) {
      const failure = classifyCrmError(error);
      // The server says which value is repeated (email or LinkedIn URL); its phone answer names none, so it is spelled out here.
      setErrorMsg(failure.kind === "conflict" && !/email|linkedin/i.test(failure.message) ? "A lead with this phone number already exists." : failure.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={`${ui["ui-card"]} ${styles["lead-create-card"]}`}>
      <div className={`${ui["ui-card-header"]} ${styles["lead-create-header"]}`}>
        <div className="ui-flex-center ui-gap-3">
          <span className={`${ui["ui-badge"]} ${ui["ui-badge-primary"]}`}>Lead entry</span>
          <h2 className={`${ui["ui-card-title"]} ui-text-lg`}>{linkedinMode ? "Create LinkedIn Lead" : "Create New Lead"}</h2>
        </div>
      </div>
      <div className={ui["ui-card-body"]}>
        {errorMsg && (
          <div className={`${ui["ui-notice"]} ${ui["ui-notice-error"]}`}>
            {errorMsg}
          </div>
        )}

        <datalist id="lead-location-suggestions">
          {LOCATION_SUGGESTIONS.map((suggestion) => <option key={suggestion} value={suggestion} />)}
        </datalist>

        <div className={styles["lead-create-grid"]}>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Owner</label>
            <input className={ui["ui-input"]} disabled value={ownerDisplay} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Company name *</label>
            <CompanyAutocomplete value={companyInfo} onChange={setCompanyInfo} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>POC *</label>
            <input className={ui["ui-input"]} value={poc} onChange={(e) => setPoc(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>{linkedinMode ? "Email" : "Email *"}</label>
            <input className={ui["ui-input"]} type="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={emailLookup.duplicate} aria-describedby={emailLookup.check ? "lead-email-duplicate-warning" : undefined} />
            <DuplicatePhoneWarning id="lead-email-duplicate-warning" lookup={emailLookup} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>{linkedinMode ? "Phone" : "Phone *"}</label>
            <div className={styles["lead-phone-control"]}>
              <CountryCodeSelect
                value={phoneCountryCode}
                onChange={setPhoneCountryCode}
              />
              <input className={ui["ui-input"]} inputMode="numeric" value={phone} onChange={(e) => setPhone(sanitizeDigits(e.target.value))} placeholder="10 digit number" aria-invalid={phoneDuplicate} aria-describedby={primaryLookup.check && (primaryLookup.check.state !== "ready" || phoneDuplicate) ? "lead-phone-duplicate-warning" : undefined} />
            </div>
            <DuplicatePhoneWarning id="lead-phone-duplicate-warning" lookup={primaryLookup} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>{linkedinMode ? "LinkedIn ID or URL *" : "LinkedIn"}</label>
            <input className={`${ui["ui-input"]} ${reminderClass(linkedin)}`} value={linkedin} onChange={(e) => setLinkedin(e.target.value)} aria-invalid={linkedinLookup.duplicate} aria-describedby={linkedinLookup.check ? "lead-linkedin-duplicate-warning" : undefined} />
            <DuplicatePhoneWarning id="lead-linkedin-duplicate-warning" lookup={linkedinLookup} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Company size</label>
            <input className={`${ui["ui-input"]} ${reminderClass(companySize)}`} value={companySize} onChange={(e) => setCompanySize(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Headquarters</label>
            <input className={`${ui["ui-input"]} ${reminderClass(headquarters)}`} value={headquarters} onChange={(e) => setHeadquarters(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Location</label>
            <input className={`${ui["ui-input"]} ${reminderClass(locations)}`} list="lead-location-suggestions" value={locations} onChange={(e) => setLocations(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Designation</label>
            <input className={`${ui["ui-input"]} ${reminderClass(designation)}`} value={designation} onChange={(e) => setDesignation(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Website</label>
            <input className={`${ui["ui-input"]} ${reminderClass(website)}`} value={website} onChange={(e) => setWebsite(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Department</label>
            <input className={ui["ui-input"]} value={department} onChange={(e) => setDepartment(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Industry</label>
            <input className={ui["ui-input"]} value={industry} onChange={(e) => setIndustry(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Technologies (comma separated)</label>
            <input className={ui["ui-input"]} value={technologies} onChange={(e) => setTechnologies(e.target.value)} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Group Owner</label>
            <Select className="w-full" triggerClassName={ui["ui-select"]} value={groupOwner} onChange={(e) => setGroupOwner(e.target.value)}>
              <option value="">Select group owner</option>
              {GROUP_OWNER_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </Select>
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Service Interest</label>
            <Select className="w-full" triggerClassName={ui["ui-select"]} value={serviceInterest} onChange={(e) => setServiceInterest(e.target.value)}>
              <option value="">Select service interest</option>
              {SERVICE_INTEREST_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
            </Select>
          </div>
          {serviceInterest === "Other" && (
            <div className={ui["ui-form-group"]}>
              <label className={ui["ui-label"]}>Other Service Interest</label>
              <input className={ui["ui-input"]} value={otherServiceInterest} onChange={(e) => setOtherServiceInterest(e.target.value)} />
            </div>
          )}
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Lead Source</label>
            <div className={styles["lead-multiselect"]}>
              <button
                type="button"
                className={`${styles["lead-multiselect-trigger"]} ${reminderClass(leadSources)}`}
                onClick={() => setSourceMenuOpen((current) => !current)}
                aria-expanded={isSourceMenuOpen}
              >
                <span className={leadSources.length ? styles["lead-multiselect-value"] : styles["lead-multiselect-placeholder"]}>
                  {leadSources.length ? leadSources.join(", ") : "Select lead source"}
                </span>
                <span className={styles["lead-multiselect-chevron"]}>v</span>
              </button>
              {isSourceMenuOpen && (
                <div className={styles["lead-multiselect-menu"]}>
                  {LEAD_SOURCE_OPTIONS.map((option) => (
                    <label className={styles["lead-checkbox-option"]} key={option}>
                      <input
                        type="checkbox"
                        checked={leadSources.includes(option)}
                        onChange={() => handleSourceChange(option)}
                      />
                      <span>{option}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Lead Stage</label>
            <input className={ui["ui-input"]} disabled value={leadStage} />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Gender</label>
            <input className={ui["ui-input"]} value={gender} onChange={(e) => setGender(e.target.value)} placeholder="e.g. Female" />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Age</label>
            <input type="number" className={ui["ui-input"]} value={age} onChange={(e) => setAge(e.target.value)} placeholder="e.g. 30" />
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Alternate No</label>
            <div className={styles["lead-phone-control"]}>
              <CountryCodeSelect
                value={alternateCountryCode}
                onChange={setAlternateCountryCode}
              />
              <input className={ui["ui-input"]} inputMode="numeric" value={alternateNumber} onChange={(e) => setAlternateNumber(sanitizeDigits(e.target.value))} placeholder="10 digit number" aria-invalid={alternateLookup.duplicate} aria-describedby={alternateLookup.check && (alternateLookup.check.state !== "ready" || alternateLookup.duplicate) ? "lead-alternate-duplicate-warning" : undefined} />
              <DuplicatePhoneWarning id="lead-alternate-duplicate-warning" lookup={alternateLookup} />
            </div>
          </div>
          <div className={ui["ui-form-group"]}>
            <label className={ui["ui-label"]}>Branch</label>
            <input className={ui["ui-input"]} value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="e.g. North America" />
          </div>

          <div className={`${ui["ui-form-group"]} ${styles["lead-create-full-span"]}`}>
            <label className={ui["ui-label"]}>Initial Notes</label>
            <textarea className={ui["ui-input"]} rows={3} value={initialNotes} onChange={(e) => setInitialNotes(e.target.value)} />
          </div>
        </div>
        <div className={ui["ui-action-row"]}>
          <BackButton to="Leads" onClick={onCancel} />
          <button className={`${ui["ui-btn"]} ${ui["ui-btn-primary"]}`} onClick={handleCreate} disabled={saving}>{saving ? "Creating..." : "Create Lead"}</button>
        </div>
      </div>
    </div>
  );
}
