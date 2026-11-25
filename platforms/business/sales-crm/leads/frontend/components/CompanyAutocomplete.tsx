"use client";

// Sales CRM — Company autocomplete.
// Searches the CRM's company (client master) records through the WP-08 endpoints and can add a new company.
// The source CRM's external (Clearbit) suggestion path was never reachable in Apex and is not ported.

import { useState, useEffect, useRef, useId } from "react";
import { classifyCrmError } from "@apex/sales-crm-shared";
import { CompanyChoice, resolveCompanyId, searchCompanyChoices } from "../lib/company/company-lookup";
import styles from "../styles/leads.module.css";
import ui from "@apex/sales-crm-shared/styles/primitives.module.css";

interface CompanyAutocompleteProps {
    value: { companyName: string; companyId?: string };
    onChange: (value: { companyName: string; companyId?: string }) => void;
}

export default function CompanyAutocomplete({ value, onChange }: CompanyAutocompleteProps) {
    const [inputValue, setInputValue] = useState(value.companyName || "");
    const [internalResults, setInternalResults] = useState<CompanyChoice[]>([]);
    const [lookupError, setLookupError] = useState("");
    const [isOpen, setIsOpen] = useState(false);
    const [activeIndex, setActiveIndex] = useState(-1);

    const wrapperRef = useRef<HTMLDivElement>(null);

    const listboxId = useId();

    useEffect(() => {
        // Clear companyId if user starts typing something else after selection
        if (value.companyName && inputValue !== value.companyName && value.companyId) {
            onChange({ companyName: inputValue, companyId: undefined });
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [inputValue]);

    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node)) {
                setIsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClickOutside);
        return () => document.removeEventListener("mousedown", handleClickOutside);
    }, []);

    useEffect(() => {
        let cancelled = false;
        const timeoutId = setTimeout(() => {
            if (inputValue.length >= 2 && (!value.companyId || inputValue !== value.companyName)) {
                searchCompanyChoices(inputValue)
                    .then((results) => { if (!cancelled) { setInternalResults(results); setLookupError(""); setIsOpen(true); } })
                    .catch((error) => { if (!cancelled) { setInternalResults([]); setLookupError(classifyCrmError(error).message); setIsOpen(true); } });
            } else if (inputValue.length < 2) {
                setInternalResults([]);
                setIsOpen(false);
            }
        }, 300);

        return () => { cancelled = true; clearTimeout(timeoutId); };
    }, [inputValue, value.companyName, value.companyId]);

    // A company that only appears in older leads is added to the client master first, so the lead can point at it.
    const choose = async (choice: Pick<CompanyChoice, "id" | "displayName" | "domain">) => {
        setLookupError("");
        try {
            const companyId = await resolveCompanyId(choice);
            setInputValue(choice.displayName);
            onChange({ companyName: choice.displayName, companyId });
            setIsOpen(false);
        } catch (error) {
            setLookupError(classifyCrmError(error).message);
        }
    };

    const handleSelectInternal = (company: CompanyChoice) => { void choose(company); };

    const handleManualAdd = () => { void choose({ id: null, displayName: inputValue.trim() }); };

    const totalItems = internalResults.length + 1; // +1 for the manual-add action

    const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        if (!isOpen) return;
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex(prev => (prev < totalItems - 1 ? prev + 1 : prev));
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex(prev => (prev > 0 ? prev - 1 : 0));
        } else if (e.key === "Enter") {
            e.preventDefault();
            if (activeIndex >= 0) {
                if (activeIndex < internalResults.length) {
                    handleSelectInternal(internalResults[activeIndex]);
                } else {
                    handleManualAdd();
                }
            }
        } else if (e.key === "Escape") {
            setIsOpen(false);
        }
    };

    return (
        <div className={styles["company-autocomplete-wrapper"]} ref={wrapperRef}>
            <input
                type="text"
                className={ui["ui-input"]}
                name="company_autocomplete"
                autoComplete="off"
                autoCorrect="off"
                spellCheck="false"
                value={inputValue}
                onChange={(e) => {
                    setInputValue(e.target.value);
                    onChange({ companyName: e.target.value, companyId: undefined });
                }}
                onKeyDown={handleKeyDown}
                onFocus={() => { if (inputValue.length >= 2) setIsOpen(true); }}
                placeholder="Type to search companies..."
                role="combobox"
                aria-expanded={isOpen}
                aria-autocomplete="list"
                aria-controls={isOpen ? listboxId : undefined}
                aria-activedescendant={activeIndex >= 0 ? `${listboxId}-option-${activeIndex}` : undefined}
            />

            {isOpen && inputValue.length >= 2 && (
                <ul
                    id={listboxId}
                    className={styles["company-autocomplete-list"]}
                    role="listbox"
                >
                    {lookupError && <li role="presentation" className={styles["lead-field-error-text"]}>{lookupError}</li>}
                    {internalResults.length > 0 && (
                        <li className={styles["company-autocomplete-group"]} role="presentation">CRM Company</li>
                    )}

                    {internalResults.map((company, idx) => (
                        <li
                            id={`${listboxId}-option-${idx}`}
                            key={company.id ?? `name-${company.displayName}`}
                            className={`${styles["company-autocomplete-item"]} ${activeIndex === idx ? styles["company-autocomplete-item--active"] : ""}`}
                            role="option"
                            aria-selected={activeIndex === idx}
                            onClick={() => handleSelectInternal(company)}
                            onMouseEnter={() => setActiveIndex(idx)}
                        >
                            <div className={styles["company-autocomplete-name"]}>{company.displayName}</div>
                            {company.domain && <div className={styles["company-autocomplete-domain"]}>{company.domain}</div>}
                        </li>
                    ))}

                    <li
                        id={`${listboxId}-option-${internalResults.length}`}
                        className={`${styles["company-autocomplete-action"]} ${activeIndex === internalResults.length ? styles["company-autocomplete-action--active"] : ""}`}
                        role="option"
                        aria-selected={activeIndex === internalResults.length}
                        onClick={handleManualAdd}
                        onMouseEnter={() => setActiveIndex(internalResults.length)}
                    >
                        {`Add "${inputValue}" as a new company`}
                    </li>
                </ul>
            )}
        </div>
    );
}
