"use client";

import { type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Copy, ExternalLink, Linkedin, Mail, MessageCircle, MessageSquare, Phone } from "lucide-react";
import { type Lead } from "@apex/sales-crm-shared";
import { emailComposeLinks, linkedinProfileLink, phoneForLink, whatsappLinks } from "../api/contact-links";
import styles from "../styles/leads.module.css";

// External hand-offs only: opening a dialler, mail client, SMS app or WhatsApp records nothing, so no call,
// message or email is counted. Logging stays in the ⋮ menu (Log Call, Message (logged only)).
//
// The choosers are small dropdowns anchored to their tile, not page-level dialogs: they stay inside the lead card,
// so nothing on the right-hand panel can paint over them. Escape or a click outside closes them and returns focus.

type Choice = "call" | "email" | "message";

export default function LeadContactActions({ lead, canViewContact, children }: { lead: Lead; canViewContact: boolean; children: ReactNode }) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [mobile, setMobile] = useState(false);
  const [selectedPhone, setSelectedPhone] = useState("");
  const [copyState, setCopyState] = useState<"" | "copied" | "failed">("");
  const rowRef = useRef<HTMLDivElement>(null);
  const triggers = useRef<Partial<Record<Choice, HTMLButtonElement | null>>>({});
  const menuId = useId();

  // Never derive protected links even when a stale/untrusted object still contains raw values.
  const numbers = canViewContact ? [...new Set([lead.phone, lead.alternateNumber].map(phoneForLink).filter((n): n is string => Boolean(n)))] : [];
  const email = canViewContact ? emailComposeLinks(lead.email) : null;
  const linkedin = canViewContact ? linkedinProfileLink(lead.linkedin) : null;
  const phone = numbers.includes(selectedPhone) ? selectedPhone : numbers[0];
  const whatsapp = whatsappLinks(phone);

  const close = (restoreFocus = true) => {
    const was = choice;
    setChoice(null);
    if (restoreFocus && was) triggers.current[was]?.focus();
  };

  const toggle = (next: Choice) => {
    if (choice === next) { close(); return; }
    // A routing hint only; it never proves an app is installed, so every chooser keeps a fallback.
    setMobile(/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent)));
    setCopyState("");
    setChoice(next);
  };

  useEffect(() => {
    if (!choice) return;
    document.getElementById(menuId)?.querySelector<HTMLElement>("a, button, select")?.focus();
    const onPointer = (event: MouseEvent) => { if (!rowRef.current?.contains(event.target as Node)) setChoice(null); };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") { event.preventDefault(); setChoice(null); triggers.current[choice]?.focus(); }
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onPointer); document.removeEventListener("keydown", onKey); };
  }, [choice, menuId]);

  const action = styles["lead-profile-action"];
  const item = styles["lead-handoff-item"];
  const trigger = (key: Choice, label: string, icon: ReactNode, enabled: boolean) => (
    <button
      ref={(el) => { triggers.current[key] = el; }}
      type="button"
      className={action}
      disabled={!enabled}
      aria-haspopup="true"
      aria-expanded={choice === key}
      aria-controls={choice === key ? menuId : undefined}
      onClick={() => toggle(key)}
    >
      {icon}{label}
    </button>
  );

  const numberPicker = numbers.length > 1 && (
    <label className={styles["lead-handoff-picker"]}>
      Phone number
      <select value={phone} onChange={(e) => setSelectedPhone(e.target.value)}>
        {numbers.map((n) => <option key={n} value={n}>{n}</option>)}
      </select>
    </label>
  );

  const copyItem = (
    <>
      <button
        type="button"
        className={item}
        onClick={async () => {
          try { await navigator.clipboard.writeText(phone); setCopyState("copied"); } catch { setCopyState("failed"); }
        }}
      >
        <Copy size={14} aria-hidden="true" />{copyState === "copied" ? "Number copied" : "Copy number"}
      </button>
      {copyState === "failed" && (
        <input className={styles["lead-handoff-copy-input"]} aria-label="Phone number to copy" readOnly value={phone ?? ""} onFocus={(e) => e.target.select()} />
      )}
    </>
  );

  return (
    <div ref={rowRef} className={styles["lead-contact-rows"]}>
      <div className={styles["lead-profile-actions"]} aria-label="Contact actions">
        {numbers.length === 1
          ? <a className={action} href={`tel:${numbers[0]}`}><Phone size={16} aria-hidden="true" />Call</a>
          : trigger("call", "Call", <Phone size={16} aria-hidden="true" />, numbers.length > 0)}
        {trigger("email", "Email", <Mail size={16} aria-hidden="true" />, Boolean(email))}
        {trigger("message", "Message", <MessageSquare size={16} aria-hidden="true" />, numbers.length > 0)}
      </div>

      {choice && canViewContact && (
        <div id={menuId} role="group" aria-label={choice === "email" ? "Email options" : choice === "call" ? "Call options" : "Message options"}
          className={`${styles["lead-handoff-menu"]} ${styles[`lead-handoff-menu-${choice}`]}`}>
          {choice === "email" && email && <>
            <a className={item} href={email.gmail} target="_blank" rel="noopener noreferrer" onClick={() => close(false)}><ExternalLink size={14} aria-hidden="true" />Gmail</a>
            <a className={item} href={email.outlook} target="_blank" rel="noopener noreferrer" onClick={() => close(false)}><ExternalLink size={14} aria-hidden="true" />Outlook</a>
            <a className={item} href={email.default} onClick={() => close(false)}><Mail size={14} aria-hidden="true" />Default email application</a>
            <p className={styles["lead-handoff-note"]}>Opens a draft. Nothing is sent or logged.</p>
          </>}
          {choice === "call" && phone && <>
            {numberPicker}
            <a className={item} href={`tel:${phone}`} onClick={() => close(false)}><Phone size={14} aria-hidden="true" />Open phone application</a>
            {copyItem}
          </>}
          {choice === "message" && phone && <>
            {numberPicker}
            <a className={item} href={`sms:${phone}`} onClick={() => close(false)}><MessageSquare size={14} aria-hidden="true" />Text message / SMS</a>
            {whatsapp ? <>
              <a className={item} href={mobile ? whatsapp.mobile : whatsapp.web} target="_blank" rel="noopener noreferrer" onClick={() => close(false)}><MessageCircle size={14} aria-hidden="true" />{mobile ? "WhatsApp" : "WhatsApp Web"}</a>
              {mobile && <a className={item} href={whatsapp.web} target="_blank" rel="noopener noreferrer" onClick={() => close(false)}><MessageCircle size={14} aria-hidden="true" />Open WhatsApp Web instead</a>}
            </> : <p className={styles["lead-handoff-note"]}>WhatsApp needs a number with an international country code.</p>}
            {copyItem}
            <p className={styles["lead-handoff-note"]}>If nothing opens, copy the number. Nothing is sent or logged.</p>
          </>}
        </div>
      )}

      <div className={styles["lead-secondary-actions"]}>
        {linkedin
          ? <a href={linkedin} target="_blank" rel="noopener noreferrer" className={action} aria-label="Open lead LinkedIn profile"><Linkedin size={16} aria-hidden="true" />LinkedIn</a>
          : <button type="button" className={action} disabled aria-label="LinkedIn unavailable"><Linkedin size={16} aria-hidden="true" />LinkedIn</button>}
        {children}
      </div>
    </div>
  );
}
