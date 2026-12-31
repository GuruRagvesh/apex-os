'use client';

import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { AssetForm, AssetFormPurpose } from './asset-form-shared';
import { formatDay, itemLabel, liveItems, signatureMethodLabel } from './asset-form-shared';
import s from './new-asset-forms.module.css';

/**
 * The company's asset form on the A4 letterhead: the only asset form in Apex (owner,
 * 22 Dec 2026). HR previews and prints it on New asset forms; the employee signs it, and
 * HR checks it, on /asset-forms/:id. Long forms run on to more pages, never cut off.
 */

export type SheetRow = { type: string; assetCode: string | null; brandModel: string | null; serialNumber: string | null; ownership: string | null; condition: string | null };
export type SheetSignature = { name: string | null; imageUrl?: string | null; typed?: string | null; note?: string | null; date?: string | null };
export type SheetData = {
  purpose: AssetFormPurpose;
  /** Below Designation (top right on later pages): "Form 1 of 3" before sending, the form's code after. */
  number: string;
  company: string; date: string; preparedBy: string;
  name: string; employeeCode: string | null; department: string | null; designation: string | null; manager: string | null; joiningDate?: string | null;
  rows: SheetRow[];
  acknowledgement: string;
  employeeSign?: Omit<SheetSignature, 'name'>;
  admin: SheetSignature;
  /** Give to a colleague: the other person signs in place of an admin, and nothing comes back to HR. */
  between?: boolean;
  /** HR's dashed box, in the order it is printed; empty until the asset is back. */
  office?: Array<string | null>;
};

export const DEFAULT_COMPANY = 'TechnoEdge Learning Services India Pvt Ltd';
export const SHEET_TITLE: Record<AssetFormPurpose, string> = { ASSIGN: 'ASSET ISSUANCE FORM', HANDOVER: 'ASSET RETURN FORM' };
const OFFICE: Record<AssetFormPurpose, [string, string[]]> = {
  ASSIGN: ['Return details · to be filled by HR when the asset comes back', ['Return date', 'Condition at return', 'Received & verified by', 'HR remark']],
  HANDOVER: ['Received by HR · fill in when checked', ['Received on', 'Condition at return', 'Received & verified by', 'HR remark']],
};
const PAGE_PX = (210 / 25.4) * 96;
const PAGE_HEIGHT_PX = (297 / 25.4) * 96;
/** Room for asset lines (px on the A4 page, measured): above the signatures, and on a page without them. */
const LAST_PAGE_ROOM = 250;
const FULL_PAGE_ROOM = 600;
/** How tall a line prints: long names wrap in their column. */
const rowHeight = (row: SheetRow) => {
  const lines = ([[row.type, 11], [row.assetCode, 11], [row.brandModel, 18], [row.serialNumber, 13], [row.ownership, 13]] as const).map(([text, fits]) => Math.ceil((text?.length ?? 0) / fits));
  return 11 + 17 * Math.max(1, ...lines);
};
const height = (rows: SheetRow[]) => rows.reduce((sum, row) => sum + rowHeight(row), 0);

export const titleCase = (value: string) => (/[a-z]/.test(value) && /[A-Z]/.test(value) ? value : value.toLowerCase().replace(/(^|[\s_/-])\w/g, (c) => c.toUpperCase()).replace(/_/g, ' '));
export const ownershipText = (ownership: string | null | undefined, entityName: string | null | undefined) =>
  ownership === 'RENTED' ? `Rental · ${entityName ?? '—'}` : ownership ? 'Company' : null;

/** The asset lines page by page; the last page always has room for the signatures. */
export function sheetPages(rows: SheetRow[]): SheetRow[][] {
  const pages: SheetRow[][] = [];
  let rest = rows;
  while (height(rest) > LAST_PAGE_ROOM) {
    let fits = 1;
    while (fits < rest.length && height(rest.slice(0, fits + 1)) <= FULL_PAGE_ROOM) fits += 1;
    pages.push(rest.slice(0, fits));
    rest = rest.slice(fits);
  }
  return [...pages, rest];
}

/** A form that was sent, as the sheet shows it. `live` holds what the employee is typing right now. */
export function sheetFromForm(form: AssetForm, { company, live, employeeSign, admin }: {
  company: string; live?: Partial<Pick<SheetData, 'name' | 'employeeCode' | 'department' | 'designation' | 'manager' | 'rows' | 'acknowledgement'>>;
  employeeSign?: SheetData['employeeSign']; admin?: Partial<SheetSignature>;
}): SheetData {
  const items = liveItems(form);
  const checked = form.purpose === 'HANDOVER' && form.verifiedAt;
  const conditions = [...new Set(items.map((item) => item.verifiedCondition).filter(Boolean))].join(', ');
  return {
    purpose: form.purpose, number: form.formCode, company, date: formatDay(form.issuedDate ?? form.sentAt), preparedBy: form.sentByName,
    name: form.enteredName ?? form.recipientName, employeeCode: form.enteredEmployeeCode ?? form.recipientEmployeeCode,
    department: form.enteredDepartment ?? form.recipientDepartment, designation: form.enteredDesignation ?? form.recipientDesignation,
    manager: form.enteredManager ?? form.recipientManager,
    rows: items.map((item) => ({
      type: item.assetTypeName ?? 'Other', assetCode: itemLabel(item), brandModel: item.brandModel, serialNumber: item.serialNumber,
      ownership: ownershipText(item.ownership, item.entityName), condition: item.employeeCondition ?? item.conditionAtIssue,
    })),
    acknowledgement: form.acknowledgementText ?? '',
    ...live,
    employeeSign: employeeSign ?? {
      typed: form.signatureMethod === 'TYPED' ? form.enteredName ?? form.recipientName : null,
      note: form.signatureMethod === 'TICK_BOX' ? 'Confirmed with the tick box in Apex' : form.signatureMethod === 'UPLOADED_COPY' ? 'Signed on paper (copy uploaded)' : form.signatureMethod ? signatureMethodLabel(form.signatureMethod) : null,
      date: form.signedAt ? formatDay(form.signedAt) : null,
    },
    admin: {
      name: form.issuedByName ?? (form.purpose === 'ASSIGN' ? form.sentByName : null),
      date: form.verifiedAt ? formatDay(form.verifiedAt) : form.issuedDate ? formatDay(form.issuedDate) : null,
      ...admin,
    },
    office: checked ? [formatDay(form.verifiedAt), conditions || null, form.verifiedByName, form.adminRemark] : undefined,
  };
}

function Signature({ role, sign }: { role: string; sign: SheetSignature }) {
  return (
    <div>
      <div className={s.line}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {sign.imageUrl ? <img src={sign.imageUrl} alt={`${role} signature`} /> : sign.typed ? <em>{sign.typed}</em> : sign.note ? <small>{sign.note}</small> : null}
      </div>
      <b>{sign.name || <span className={s.blank} />}</b><span>{role}</span>
      <div><span>Date: {sign.date ?? <span className={s.blank} style={{ minWidth: '20mm' }} />}</span></div>
    </div>
  );
}

/** One person's form on the letterhead (one or more A4 pages). */
export function AssetFormSheet({ data }: { data: SheetData }) {
  const pages = sheetPages(data.rows);
  return (
    <>
      {pages.map((rows, page) => {
        const from = pages.slice(0, page).flat().length;
        const last = page === pages.length - 1;
        const number = `${data.number}${pages.length > 1 ? ` · Page ${page + 1} of ${pages.length}` : ''}`;
        return (
          <div key={page} className={s.sheet}>
            <div className={s.in}>
              {page > 0 && <div className={s.fno}>{number}</div>}
              <h2 className={s.title}>{data.between && data.purpose === 'HANDOVER' ? 'ASSET HANDOVER FORM' : SHEET_TITLE[data.purpose]}</h2>
              <div className={s.sub}>Company / entity: <b>{data.company}</b></div>
              <div className={s.meta}><span>Date: <b>{data.date}</b></span><span>Items: <b>{data.rows.length}</b></span><span>Prepared by: <b>{data.preparedBy}</b></span></div>
              {page === 0 && (
                <div className={s.sec}><h4>1. Employee details</h4>
                  <div className={s.kv}>
                    <div><span>Name:</span><b>{data.name}</b></div>
                    <div><span>Employee ID:</span><b>{data.employeeCode || '—'}</b></div>
                    <div><span>Department:</span><b>{data.department || '—'}</b></div>
                    <div><span>Designation:</span><b>{data.designation || '—'}</b></div>
                    <div><span>Reporting manager:</span><b>{data.manager || '—'}</b></div>
                    <div><span>Form number:</span><b>{number}</b></div>
                    {data.joiningDate && <div><span>Joining date:</span><b>{data.joiningDate}</b></div>}
                  </div>
                </div>
              )}
              {(rows.length > 0 || page === 0) && (
                <div className={s.sec}><h4>2. Asset details{page > 0 ? ' (continued)' : ''}</h4>
                  <table className={s.items}>
                    <thead><tr>{['#', 'Category', 'Asset ID', 'Brand / model', 'Serial no.', 'Ownership', 'Qty', data.purpose === 'HANDOVER' && !data.between ? 'Condition at return' : 'Condition'].map((h) => <th key={h}>{h}</th>)}</tr></thead>
                    <tbody>
                      {rows.map((row, i) => (
                        <tr key={i}>
                          <td className={s.c}>{from + i + 1}</td><td>{titleCase(row.type)}</td><td>{row.assetCode ? <b>{row.assetCode}</b> : ''}</td>
                          <td>{row.brandModel ?? ''}</td><td>{row.serialNumber ?? ''}</td><td>{row.ownership ?? ''}</td>
                          <td className={s.c}>1</td><td>{row.condition ?? ''}</td>
                        </tr>
                      ))}
                      {page === 0 && Array.from({ length: Math.max(0, 3 - rows.length) }, (_, i) => <tr key={`b${i}`}>{Array.from({ length: 8 }, (_, c) => <td key={c} />)}</tr>)}
                    </tbody>
                  </table>
                </div>
              )}
              {last && (
                <>
                  <div className={s.sec}><h4>3. Acknowledgement</h4><p className={s.ack}>{data.acknowledgement}</p></div>
                  <div className={s.sec}><h4>4. Signatures</h4>
                    <div className={s.sigs}>
                      <Signature role="Employee" sign={{ ...data.employeeSign, name: data.name }} />
                      <Signature role="Reporting manager" sign={{ name: data.manager }} />
                      <Signature role={data.between ? (data.purpose === 'ASSIGN' ? 'Colleague (given by)' : 'Colleague (given to)') : data.purpose === 'ASSIGN' ? 'Admin (issued by)' : 'Admin (received by)'} sign={data.admin} />
                    </div>
                  </div>
                  {!(data.between && data.purpose === 'HANDOVER') && <div className={s.office}><h4>{OFFICE[data.purpose][0]}</h4><div className={s.kv}>{OFFICE[data.purpose][1].map((label, i) => <div key={label}><span>{label}:</span>{data.office?.[i] && <b>{data.office[i]}</b>}</div>)}</div></div>}
                </>
              )}
            </div>
          </div>
        );
      })}
    </>
  );
}

/** The A4 pages scaled down to the width of the box they sit in. `data` null: an empty page saying so. */
export function SheetPreview({ data, className = '' }: { data: SheetData | null; className?: string }) {
  const stageRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0.5);
  useLayoutEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const fit = () => setZoom(Math.min(1, (el.clientWidth - 24) / PAGE_PX));
    fit();
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', fit); return () => window.removeEventListener('resize', fit); }
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pages = data ? sheetPages(data.rows).length : 1;
  return (
    <div ref={stageRef} className={`overflow-auto bg-[var(--bg-tertiary)] p-3 ${className}`}>
      <div style={{ width: PAGE_PX * zoom, height: PAGE_HEIGHT_PX * pages * zoom }}>
        <div style={{ transform: `scale(${zoom})`, transformOrigin: 'top left', width: PAGE_PX }}>
          {data ? <AssetFormSheet data={data} /> : <div className={s.sheet}><div className={s.in}><div className={s.empty}>No forms yet</div></div></div>}
        </div>
      </div>
    </div>
  );
}

/** What the browser prints: only the sheets, edge to edge. Hidden on screen. */
export function SheetPrintArea({ children }: { children: ReactNode }) {
  return <div className={s.printRoot} aria-hidden="true">{children}</div>;
}
