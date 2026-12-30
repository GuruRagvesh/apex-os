'use client';

import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, unwrap as r } from '@apex/shared-auth';
import { useAuthStore } from '@apex/core-identity';
import { PageHeader } from '@apex/shared-ui';
import { SearchableSelect } from '@apex/shared-ui/components/searchable-select';
import toast from 'react-hot-toast';
import { AlertCircle, AlertTriangle, CheckCircle2, Info, Plus, Printer, RotateCcw, Stamp, Trash2, XCircle } from 'lucide-react';
import {
  AssetForm, AssetFormItem, AssetFormStatusBadge, CONDITIONS, ENTITIES, FormDocument, FormSignatureFile, ReadField, TypeCircle, liveItems,
  heldItems, isAwaitingEmployee, isOpenFormStatus, formatDay, formatMoment, isLaptopType, itemLabel, outcomeLabel, signatureMethodLabel, typeLabel,
} from '../../assets/asset-form-shared';
import { SignedCopies, useAuthedFile } from '../../assets/asset-form-signature';
import { OldItemChoice } from './old-item-choice';
import { EmployeePhotoCamera, SavedFormPhoto, uploadEmployeePhoto } from '../../assets/employee-photo';
import { SavedSignatureControl, letterheadEntities, useCompanyInfo, useSavedSignatureUrl } from '../../assets/asset-form-print';
import { AssetFormSheet, DEFAULT_COMPANY, SheetPreview, SheetPrintArea, ownershipText, sheetFromForm } from '../../assets/asset-form-sheet';
import { formatCompanyDate } from '@/lib/company-date';
import { assetFormBack } from '@/lib/asset-form-back';
import { AssetPicker, RegistryAsset, availabilityNote } from './asset-picker';
import { SignedCopyCheck } from './signed-copy-check';

type Details = { name: string; employeeCode: string; department: string; designation: string; manager: string };
type Detail = AssetForm & {
  acknowledgementPreview: string; viewer: { isRecipient: boolean; canManage: boolean };
  /** What Apex already knows about the employee; null values are left for them to type. */
  prefill: { [K in keyof Details]: string | null } | null;
  /** Give to a colleague: this person gives the item to, or gets it from, the other one. */
  transfer?: { giverName: string; colleagueName: string; moved: boolean } | null;
  /** The employee may ask HR for one more asset on the same ticket. */
  canAskMore?: boolean;
  /** Approved "Other" items on the ticket: they may have no serial number. */
  otherTypes?: string[];
  /** Return forms: the photo taken when each asset was issued, and whether it is for a repair request. */
  forRepair?: boolean;
  /** Return forms from a request: the condition or problem the employee gave there, per asset. */
  asked?: Array<{ assetId: string; condition: string; remark: string | null }>;
  /** Return form of a replacement: old assets the employee may keep, because no new one is spare. */
  keepChoice?: string[];
  /** The employee's photo (or older drawn signature) and the signed copies (no storage keys). */
  signatures?: FormSignatureFile[];
  documents?: FormDocument[];
};
/** The employee's answer for an asset HR picked: correct, or what is wrong with it. */
type Answer = { ok: boolean; remark: string };
const DETAIL_KEYS: Array<keyof Details> = ['name', 'employeeCode', 'department', 'designation', 'manager'];
type Block = {
  key: string; type: string; asset: RegistryAsset | null; brandModel: string; serialNumber: string;
  /** "My asset isn't in this list": the employee types the details instead of picking. */
  unlisted: boolean; stickerCode: string;
  /** "Other": not an asset type; `type` holds what was typed. */
  custom?: boolean;
  /** Rental company "Other": its name is typed in entityName. */
  otherEntity?: boolean;
  ownership: '' | 'OWNED' | 'RENTED'; entityName: string; condition: string; date: string; charger: boolean | null; remark: string;
};
/** HR's answer per flagged item. LINK / REGISTER are for assets the employee couldn't find in Apex. */
type Resolution = { decision?: 'ASSIGN' | 'REJECT' | 'LINK' | 'REGISTER'; assetId?: string; linkCode?: string; assetCode?: string };
type Decision = Resolution & { note: string };
/** needsRepair stays empty until HR ticks or unticks it; the server uses the same default. */
type Check = Resolution & { condition: string; needsRepair?: boolean };
const needsResolving = (item: AssetFormItem) => item.unregistered && !item.assetId;
/** What HR still has to choose for an asset that isn't in Apex, or null when it's complete. */
const resolutionGap = (item: AssetFormItem, answer: Resolution | undefined) => {
  if (!answer?.decision) return `Choose link, register or reject for ${itemLabel(item)}.`;
  if (answer.decision === 'LINK' && !answer.assetId) return `Pick the Apex asset to link ${itemLabel(item)} to.`;
  return null;
};

const errorText = (error: any, fallback: string) => error?.response?.data?.message ?? fallback;
const askedOf = (form: Detail, assetId: string | null) => form.asked?.find((row) => row.assetId === assetId);
let blockSeq = 0;
/** Blocks are listed per asset type; every "Other" item shares one group. */
const OTHER = 'OTHER_ITEMS';
const entityIsOther = (block: Block) => Boolean(block.otherEntity || (block.entityName && !(ENTITIES as readonly string[]).includes(block.entityName)));
const groupOf = (block: Block) => (block.custom ? OTHER : block.type);
const groupLabel = (group: string) => (group === OTHER ? 'Other' : typeLabel(group));

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="apex-card rounded-card p-4 sm:p-6">
      <h2 className="mb-4 text-base font-semibold text-[var(--text-primary)]">{title}</h2>
      {children}
    </section>
  );
}

function TextField({ label, value, onChange, required, type = 'text', placeholder, maxLength = 120, hint }: {
  label: string; value: string; onChange: (value: string) => void; required?: boolean; type?: string; placeholder?: string; maxLength?: number; hint?: string;
}) {
  return (
    <label className="grid min-w-0 content-start gap-1.5">
      <span className="apex-label">{label}{required ? <span className="text-[var(--danger-text)]"> *</span> : <span className="font-normal text-[var(--text-tertiary)]"> (optional)</span>}</span>
      <input type={type} value={value} maxLength={maxLength} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} className="apex-input h-9 min-w-0 rounded-control px-3 text-sm" />
      {hint && <span className="text-xs text-[var(--text-tertiary)]">{hint}</span>}
    </label>
  );
}

/** Where what the employee typed differs from their Apex profile (HR only). */
function profileDifferences(form: Detail): Array<[string, string, string]> {
  const pairs: Array<[string, string | null, string | null]> = [
    ['Employee name', form.enteredName, form.recipientName], ['Employee ID', form.enteredEmployeeCode, form.recipientEmployeeCode],
    ['Department', form.enteredDepartment, form.recipientDepartment], ['Designation', form.enteredDesignation, form.recipientDesignation],
    ['Reporting manager', form.enteredManager, form.recipientManager],
  ];
  return pairs.filter((pair): pair is [string, string, string] => Boolean(pair[1] && pair[2] && pair[1].trim().toLowerCase() !== pair[2].trim().toLowerCase()));
}

/**
 * One asset form that was sent. The form itself is the company's A4 form (asset-form-sheet):
 * what the employee fills in beside it appears on it straight away. HR's review, check-in and
 * signed-copy check sit in the same column once the form is back.
 */
export default function AssetFormPage() {
  const { id } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { user, hasHydrated } = useAuthStore();
  const query = useQuery({ queryKey: ['asset-form', id], queryFn: () => r<Detail>(api.get(`/asset-forms/${id}`)), enabled: hasHydrated && Boolean(id), retry: false });
  const form = query.data;
  // Printed, or with a signed copy, the form can still be filled in online (same rule as the server).
  const canFill = Boolean(form?.viewer.isRecipient && isOpenFormStatus(form.status));
  const typesQuery = useQuery({ queryKey: ['asset-form-types', id], queryFn: () => r<string[]>(api.get(`/asset-forms/${id}/types`)), enabled: canFill && !form?.transfer, staleTime: 5 * 60_000 });
  const issuersQuery = useQuery({ queryKey: ['asset-form-issuers', id], queryFn: () => r<Array<{ id: string; name: string }>>(api.get(`/asset-forms/${id}/issuers`)), enabled: canFill && !form?.transfer, staleTime: 5 * 60_000 });

  const today = useMemo(() => formatCompanyDate(new Date()), []);
  // Starts from the Apex profile; whatever the employee types replaces it.
  const [edits, setEdits] = useState<Partial<Details>>({});
  const details = Object.fromEntries(DETAIL_KEYS.map((key) => [key, edits[key] ?? form?.prefill?.[key] ?? ''])) as Details;
  const setDetail = (key: keyof Details) => (value: string) => setEdits((current) => ({ ...current, [key]: value }));
  const detailHint = (key: keyof Details) => {
    const known = form?.prefill?.[key];
    if (!known) return key === 'manager' ? 'Not set in Apex. Type your reporting manager’s name.' : undefined;
    return edits[key] === undefined || edits[key] === known ? 'From your Apex profile. Change it if it’s wrong.' : undefined;
  };
  // A return form starts with what HR ticked or typed on it; the employee checks it and adds the rest.
  const fromHr = useMemo(() => (form?.purpose !== 'HANDOVER' ? [] : form.items.filter((item) => !item.outcome).map((item): Block => item.assetId ? {
    key: `hr-${item.id}`, type: (item.assetTypeName ?? '').toUpperCase(), unlisted: false, stickerCode: '', brandModel: item.brandModel, serialNumber: item.serialNumber ?? '',
    asset: {
      id: item.assetId, assetCode: item.assetCode ?? '', brandModel: item.brandModel, specification: item.specification, serialNumber: item.serialNumber,
      ownership: item.ownership, entityName: item.entityName, chargerIncluded: false, availability: 'HELD_BY_EMPLOYEE', heldBy: null,
    },
    ownership: item.ownership === 'RENTED' ? 'RENTED' : 'OWNED', entityName: item.entityName ?? '', condition: askedOf(form, item.assetId)?.condition ?? 'Good', date: today, charger: isLaptopType(item.assetTypeName) ? true : null, remark: askedOf(form, item.assetId)?.remark ?? '',
  } : ({
    key: `hr-${item.id}`, type: item.brandModel || item.assetTypeName || '', custom: true, asset: null, unlisted: true, stickerCode: '', brandModel: item.brandModel, serialNumber: item.serialNumber ?? '',
    ownership: 'OWNED', entityName: 'Company', condition: 'Good', date: today, charger: null, remark: '',
  }))), [form, today]);
  const [ownBlocks, setOwnBlocks] = useState<Block[] | null>(null);
  const blocks = ownBlocks ?? fromHr;
  const setBlocks = (change: (current: Block[]) => Block[]) => setOwnBlocks((current) => change(current ?? fromHr));
  // No new one is spare: the employee returns the old one now, or keeps using it.
  const [oldItems, setOldItems] = useState<Record<string, 'RETURN' | 'KEEP'>>({});
  const mayKeep = (block: Block) => Boolean(block.asset && form?.purpose === 'HANDOVER' && form.keepChoice?.includes(block.asset.id));
  const oldItemOf = (block: Block) => (mayKeep(block) ? oldItems[block.asset!.id] : 'RETURN');
  const returning = blocks.filter((block) => oldItemOf(block) !== 'KEEP');
  const kept = blocks.filter((block) => oldItemOf(block) === 'KEEP').map((block) => block.asset!.id);
  const keepsAll = kept.length > 0 && !returning.length;
  const [answers, setAnswers] = useState<Record<string, Answer>>({});
  const [askMore, setAskMore] = useState(false);
  // HR already picked the assets: they arrive filled in, and the employee confirms each one.
  const picked = canFill && form && form.purpose === 'ASSIGN' ? form.items.filter((item) => item.outcome !== 'CANCELLED') : [];
  const hasPicked = picked.length > 0;
  const answerOf = (itemId: string): Answer => answers[itemId] ?? { ok: true, remark: '' };
  const [chosenIssuer, setIssuedById] = useState('');
  // The HR person who sent the form is the usual issuer; the employee can change it.
  const issuedById = chosenIssuer || (form && (issuersQuery.data ?? []).some((person) => person.id === form.sentById) ? form.sentById : '');
  const [acknowledged, setAcknowledged] = useState(false);
  // The live photo that signs the form. It is saved on submit, once, even if the submit has to be tried again.
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const savedPhoto = useRef<{ photo: Blob; id: string } | null>(null);
  useEffect(() => {
    if (!photo) return undefined;
    const url = URL.createObjectURL(photo);
    setPhotoUrl(url);
    return () => { URL.revokeObjectURL(url); setPhotoUrl(null); };
  }, [photo]);
  // HR printing: put their saved signature in the admin box (only when they are that admin).
  const [useSavedSignature, setUseSavedSignature] = useState(false);
  const adminSignatureUrl = useSavedSignatureUrl(useSavedSignature && Boolean(form?.viewer.canManage));
  const company = useCompanyInfo();
  const drawn = form?.signatureMethod === 'DRAWN' || form?.signatureMethod === 'PHOTO' ? form.signatures?.find((sig) => sig.kind === 'EMPLOYEE_FORM') ?? null : null;
  const drawnUrl = useAuthedFile(drawn ? `/asset-forms/${id}/signatures/${drawn.id}/image` : null);
  // My assets "Download form" opens the form with ?print=1: print once it has loaded.
  const loaded = Boolean(form);
  useEffect(() => {
    if (!loaded || typeof window === 'undefined' || new URLSearchParams(window.location.search).get('print') !== '1') return undefined;
    let timer = 0;
    const letterhead = new Image();
    letterhead.onload = letterhead.onerror = () => { timer = window.setTimeout(() => window.print(), 600); };
    letterhead.src = '/brand/letterhead-a4.jpg';
    return () => { letterhead.onload = letterhead.onerror = null; window.clearTimeout(timer); };
  }, [loaded]);
  const [formError, setFormError] = useState('');
  const [decisions, setDecisions] = useState<Record<string, Decision>>({});
  const [checks, setChecks] = useState<Record<string, Check>>({});
  const [adminRemark, setAdminRemark] = useState('');
  const [confirmCancel, setConfirmCancel] = useState(false);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['asset-form', id] });
    await qc.invalidateQueries({ queryKey: ['asset-forms'] });
    await qc.invalidateQueries({ queryKey: ['asset-management'] });
  };
  const submit = useMutation({
    mutationFn: async () => {
      if (keepsAll) return r<AssetForm>(api.post(`/asset-forms/${id}/keep`, { kept }));
      if (photo && savedPhoto.current?.photo !== photo) savedPhoto.current = { photo, id: await uploadEmployeePhoto(id, photo) };
      const signature = { method: 'PHOTO', photoId: savedPhoto.current?.id };
      return r<AssetForm>(api.post(`/asset-forms/${id}/submit`, hasPicked ? {
      acknowledged, details, issuedById, signature,
      confirm: picked.map((item) => ({ itemId: item.id, ok: answerOf(item.id).ok, remark: answerOf(item.id).ok ? undefined : answerOf(item.id).remark })),
    } : {
      acknowledged, details, issuedById, signature,
      ...(kept.length > 0 && { kept }),
      items: returning.map((block) => ({
        ...(block.unlisted
          ? { unregistered: true, assetType: block.type.trim(), enteredAssetCode: block.stickerCode, ...(block.custom && { custom: true }) }
          : { assetId: block.asset?.id }),
        brandModel: block.brandModel, serialNumber: block.serialNumber, ownership: block.ownership,
        entityName: block.ownership === 'OWNED' ? 'Company' : block.entityName, condition: block.condition, date: block.date,
        chargerIncluded: isLaptopType(block.type) ? block.charger : undefined, remark: block.remark,
      })),
    }));
    },
    onSuccess: async (saved) => {
      const waiting = saved.status === 'SUBMITTED';
      toast.success(form?.transfer ? (waiting ? 'Form submitted. HR will look at what you reported.' : 'Form submitted.') : keepsAll ? 'Saved. You keep using it, and HR has been told.' : saved.purpose === 'HANDOVER' ? 'Handover submitted. HR will check the assets in.'
        : waiting ? (hasPicked ? 'Form submitted. HR will look at the assets you flagged.' : 'Form submitted. Some assets need an HR check before they are assigned to you.') : 'Form submitted. The assets are now assigned to you.');
      await refresh();
    },
    onError: (error) => setFormError(errorText(error, 'The form could not be submitted. Try again.')),
  });
  const review = useMutation({
    mutationFn: () => r(api.post(`/asset-forms/${id}/review`, { adminRemark, items: Object.entries(decisions).map(([itemId, decision]) => ({ itemId, ...decision })) })),
    onSuccess: async () => { toast.success('Review saved. The form is complete.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The review could not be saved.')),
  });
  const verify = useMutation({
    mutationFn: () => r(api.post(`/asset-forms/${id}/verify`, { adminRemark, items: Object.entries(checks).map(([itemId, check]) => ({ itemId, ...check })) })),
    onSuccess: async () => { toast.success('Assets checked in. The handover is complete.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The check-in could not be saved.')),
  });
  const resend = useMutation({
    mutationFn: () => r<{ emailed: boolean }>(api.post(`/asset-forms/${id}/resend`)),
    onSuccess: async (result) => { toast.success(result.emailed ? `Sent again to ${form!.recipientEmail}` : 'Sent again in Apex. The email could not be delivered.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The form could not be sent again.')),
  });
  const markPrinted = useMutation({
    mutationFn: () => r(api.post(`/asset-forms/${id}/printed`)),
    onSuccess: async () => { toast.success('Marked as printed. Apex stops the reminder emails.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The form could not be marked as printed.')),
  });
  const completeFromCopy = useMutation({
    mutationFn: () => r(api.post(`/asset-forms/${id}/verify`, { adminRemark })),
    onSuccess: async () => { toast.success('Signed copy checked. The form is complete.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The form could not be completed.')),
  });
  const cancel = useMutation({
    mutationFn: () => r(api.post(`/asset-forms/${id}/cancel`, {})),
    onSuccess: async () => { setConfirmCancel(false); toast.success('Form cancelled.'); await refresh(); },
    onError: (error) => toast.error(errorText(error, 'The form could not be cancelled.')),
  });

  if (!hasHydrated || query.isLoading) {
    return <div className="apex-green-section max-w-5xl space-y-4">{[0, 1, 2].map((i) => <div key={i} className="h-40 animate-pulse rounded-card bg-[var(--bg-secondary)]" />)}</div>;
  }
  if (query.isError || !form) {
    return (
      <div className="apex-green-section mx-auto max-w-lg rounded-card border border-[var(--border-primary)] bg-[var(--surface-card)] p-6 text-center">
        <AlertCircle size={24} className="mx-auto text-[var(--danger-text)]" />
        <h1 className="mt-3 text-base font-semibold text-[var(--text-primary)]">This asset form could not be opened</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">{errorText(query.error, 'It may have been sent to someone else.')}</p>
        <button type="button" onClick={() => query.refetch()} className="apex-btn apex-btn-secondary mt-4 rounded-control">Try again</button>
      </div>
    );
  }

  const isAssign = form.purpose === 'ASSIGN';
  const transfer = form.transfer ?? null;
  const other = transfer && (isAssign ? transfer.giverName : transfer.colleagueName);
  const single = form.scope === 'SINGLE';
  const canReview = form.viewer.canManage && isAssign && form.status === 'SUBMITTED';
  const canVerify = form.viewer.canManage && !isAssign && form.status === 'SUBMITTED';
  const items = liveItems(form);
  const pendingItems = items.filter((item) => item.outcome === 'PENDING_REVIEW');
  const tickedTypes = [...new Set(blocks.map(groupOf))];
  const shownTypes = typesQuery.data ?? [];
  const needsSerial = (block: Block) => block.unlisted && !form.otherTypes?.includes(block.type) && !(block.custom && !shownTypes.includes(block.type.trim().toUpperCase()));
  const pickedIds = new Set(blocks.map((block) => block.asset?.id).filter(Boolean));

  const newBlock = (type: string): Block => ({
    key: `block-${++blockSeq}`, type: type === OTHER ? '' : type, custom: type === OTHER, asset: null, unlisted: type === OTHER, stickerCode: '', brandModel: '', serialNumber: '', ownership: '', entityName: '',
    condition: 'Good', date: today, charger: isLaptopType(type) ? true : null, remark: '',
  });
  const toggleType = (type: string) => {
    setFormError('');
    setBlocks((current) => current.some((block) => groupOf(block) === type)
      ? current.filter((block) => groupOf(block) !== type)
      : single ? [newBlock(type)] : [...current, newBlock(type)]);
  };
  const updateBlock = (key: string, patch: Partial<Block>) => setBlocks((current) => current.map((block) => (block.key === key ? { ...block, ...patch } : block)));
  const pick = (key: string, asset: RegistryAsset) => updateBlock(key, {
    asset, brandModel: asset.brandModel, serialNumber: asset.serialNumber ?? '',
    ownership: asset.ownership === 'RENTED' ? 'RENTED' : 'OWNED', entityName: asset.entityName ?? '',
  });

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const unanswered = blocks.find((block) => !oldItemOf(block));
    if (unanswered) return setFormError(`Choose Return it or Keep using it for ${unanswered.asset?.assetCode}.`);
    if (keepsAll) { setFormError(''); submit.mutate(); return undefined; }
    const labels: Record<keyof Details, string> = { name: 'your name', employeeCode: 'your employee ID', department: 'your department', designation: 'your designation', manager: 'your reporting manager' };
    const missingDetail = (Object.keys(labels) as Array<keyof Details>).find((key) => !details[key].trim());
    if (missingDetail) return setFormError(`Enter ${labels[missingDetail]}.`);
    const flaggedWithoutReason = picked.find((item) => !answerOf(item.id).ok && !answerOf(item.id).remark.trim());
    if (flaggedWithoutReason) return setFormError(`Say what is wrong with ${flaggedWithoutReason.assetCode}.`);
    if (!hasPicked && !blocks.length) return setFormError(single ? 'Tick the type of asset.' : 'Tick every type of asset on this form.');
    for (const [index, block] of (hasPicked || transfer ? [] : returning).entries()) {
      if (block.custom && !block.type.trim()) return setFormError('Type what the other item is.');
      const label = `${typeLabel(block.type)}${returning.length > 1 ? ` (${index + 1})` : ''}`;
      if (!block.asset && !block.unlisted) return setFormError(`Pick the Asset ID for ${label}, or choose “My asset isn’t in this list”.`);
      if (needsSerial(block) && !block.serialNumber.trim()) return setFormError(`Enter the serial number of ${label}. It’s on the label underneath, so HR can find it.`);
      if (!block.brandModel.trim()) return setFormError(`Enter the brand / model for ${label}.`);
      if (!block.ownership) return setFormError(`Choose Company or Rental for ${label}.`);
      if (block.ownership === 'RENTED' && !block.entityName.trim()) return setFormError(`Choose the rental company for ${label}.`);
      if (!block.date) return setFormError(`Enter the ${isAssign ? 'issue' : 'return'} date for ${label}.`);
    }
    if (!issuedById && !transfer) return setFormError(isAssign ? 'Choose the admin who issued the asset.' : 'Choose the admin you handed the asset to.');
    if (!photo) return setFormError('Take your photo to submit the form.');
    if (!acknowledged) return setFormError('Tick the confirmation box to submit the form.');
    setFormError('');
    submit.mutate();
  };

  const statusLine = {
    SENT: form.viewer.isRecipient
      ? (hasPicked ? 'HR filled in your assets. Check them, take your photo and submit.' : 'Fill in every section, take your photo and submit.')
      : `Waiting for ${form.recipientName} to fill it in.`,
    SUBMITTED: isAssign
      ? (form.viewer.canManage ? 'Some assets need your review before they are assigned.' : 'Submitted. HR is checking some of the assets.')
      : (form.viewer.canManage ? 'The employee handed these assets over. Check them in below.' : 'You handed these assets over. HR will check them in.'),
    PRINTED: form.viewer.isRecipient
      ? 'HR printed this form for you to sign on paper. Upload the signed copy below, or fill it in online.'
      : `Printed for ${form.recipientName} to sign on paper. Upload the signed copy when it comes back.`,
    SIGNED_COPY_RECEIVED: form.viewer.canManage ? 'A signed copy was uploaded. Check it below to complete the form.' : 'Your signed copy was uploaded. HR will check it.',
    COMPLETED: transfer ? (transfer.moved ? `The item is now with ${transfer.colleagueName}.` : `Signed. Waiting for ${other} to sign their form.`) : form.verifiedAt && !form.submittedAt ? 'HR checked the signed copy. The form is complete.' : isAssign ? 'Submitted and complete.' : 'HR checked the returned assets in.',
    CANCELLED: form.cancelledByName === form.recipientName ? 'Nothing was handed over.' : 'HR cancelled this form. Nothing needs to be filled in.',
  }[form.status];
  const differences = form.viewer.canManage && form.acknowledgedAt ? profileDifferences(form) : [];

  // The company form, with what is being filled in right now.
  const companyName = company.data?.companyName?.trim() || DEFAULT_COMPANY;
  const typedRows = returning.map((block) => ({
    type: block.type || 'Other', assetCode: block.asset?.assetCode ?? (block.stickerCode || null), brandModel: block.brandModel || null, serialNumber: block.serialNumber || null,
    ownership: ownershipText(block.ownership || null, block.entityName || null), condition: block.condition,
  }));
  const employeeSign = canFill ? {
    imageUrl: photoUrl,
  } : drawnUrl ? { imageUrl: drawnUrl, date: formatDay(form.signedAt) } : undefined;
  const issuerName = other ?? (canFill ? (issuersQuery.data ?? []).find((person) => person.id === issuedById)?.name : undefined);
  const sheet = { ...sheetFromForm(form, {
    company: letterheadEntities(form, companyName).join(' · '),
    live: {
      ...(canFill && { name: details.name, employeeCode: details.employeeCode, department: details.department, designation: details.designation, manager: details.manager }),
      ...(canFill && !hasPicked && { rows: typedRows }),
      ...(!form.acknowledgementText && { acknowledgement: form.acknowledgementPreview.replace('___', (canFill ? details.name.trim() : form.recipientName) || '____________________') }),
    },
    employeeSign,
    admin: { ...(issuerName && { name: issuerName }), ...(adminSignatureUrl && !transfer && { name: form.issuedByName ?? user?.name ?? null, imageUrl: adminSignatureUrl }) },
  }), between: Boolean(transfer) };

  return (
    <div className="asset-form-page apex-green-section space-y-4">
      <PageHeader
        breadcrumb={[assetFormBack(id, form.viewer.canManage), { label: form.formCode }]}
        title={isAssign ? 'Asset issuance form' : transfer ? 'Asset handover form' : 'Asset return form'}
        description={<span className="inline-flex flex-wrap items-center gap-2">{form.formCode} <AssetFormStatusBadge status={form.status} /> <span>{statusLine}</span></span>}
        actions={(
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => window.print()} className="apex-btn apex-btn-secondary inline-flex items-center gap-2 rounded-control"><Printer size={14} /> Download / print form</button>
            {form.viewer.canManage && form.status === 'SENT' && (
              <button type="button" disabled={markPrinted.isPending} onClick={() => markPrinted.mutate()} className="apex-btn apex-btn-secondary inline-flex items-center gap-2 rounded-control disabled:opacity-50"><Stamp size={14} /> {markPrinted.isPending ? 'Saving…' : 'Mark as printed'}</button>
            )}
            {form.viewer.canManage && isOpenFormStatus(form.status) && (
              <button type="button" onClick={() => setConfirmCancel(true)} className="apex-btn apex-btn-ghost inline-flex items-center gap-2 rounded-control"><XCircle size={14} /> Cancel form</button>
            )}
            {form.viewer.canManage && isAwaitingEmployee(form.status) && (
              <button type="button" disabled={resend.isPending} onClick={() => resend.mutate()} className="apex-btn apex-btn-secondary inline-flex items-center gap-2 rounded-control disabled:opacity-50"><RotateCcw size={14} /> {resend.isPending ? 'Sending…' : 'Send again'}</button>
            )}
          </div>
        )}
      />

      {form.status === 'CANCELLED' && (
        <div className="flex items-start gap-2 rounded-card bg-[var(--neutral-bg)] px-4 py-3 text-sm text-[var(--text-secondary)]">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>{form.cancelledByName === form.recipientName ? 'Closed' : 'Cancelled'} by {form.cancelledByName} on {formatMoment(form.cancelledAt)}{form.cancelReason ? `: ${form.cancelReason}` : '.'}</span>
        </div>
      )}
      {isAwaitingEmployee(form.status) && !canFill && (
        <div className="flex items-start gap-2 rounded-card bg-[var(--info-bg)] px-4 py-3 text-sm text-[var(--info-text)]">
          <Info size={16} className="mt-0.5 shrink-0" />
          <span>Sent to {form.recipientName} ({form.recipientEmail}) on {formatMoment(form.sentAt)} by {form.sentByName}. Email: {form.emailSentAt ? `sent ${formatMoment(form.emailSentAt)}` : 'not delivered'}. {form.viewer.canManage && (form.status === 'PRINTED' ? 'Reminders: stopped, the form was printed for a paper signature. ' : form.reminderCount ? `Reminders: ${form.reminderCount} of 3 sent, last ${formatMoment(form.lastReminderAt!)}. ` : 'Reminders: none yet; Apex emails one the next weekday at 10:00, then every 2 days (3 at most). ')}Only {form.recipientName} can fill it in.</span>
        </div>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(320px,1fr)_minmax(0,1.3fr)]">
      <section aria-label="Asset form" className="min-w-0 overflow-hidden rounded-card border border-[var(--border-primary)] lg:sticky lg:top-4 lg:order-2">
        <SheetPreview data={sheet} className="lg:max-h-[calc(100dvh-120px)]" />
      </section>

      <div className="min-w-0 space-y-4">
      {canFill && (
        <form onSubmit={onSubmit} noValidate className="space-y-4">
          <Section title="Your details">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <TextField label="Employee name" value={details.name} onChange={setDetail('name')} required placeholder="First, middle and last name" hint={detailHint('name')} />
              <TextField label="Employee ID" value={details.employeeCode} onChange={setDetail('employeeCode')} required placeholder="e.g. TE-21" maxLength={40} hint={detailHint('employeeCode')} />
              <TextField label="Department" value={details.department} onChange={setDetail('department')} required hint={detailHint('department')} />
              <TextField label="Designation" value={details.designation} onChange={setDetail('designation')} required hint={detailHint('designation')} />
              <TextField label="Reporting manager" value={details.manager} onChange={setDetail('manager')} required hint={detailHint('manager')} />
            </div>
          </Section>

          <Section title={transfer ? (isAssign ? `Item from ${other}` : `Item you are giving to ${other}`) : isAssign ? 'Your assets' : 'Assets you are handing over'}>
            {hasPicked ? (
              <div className="space-y-3">
                {picked.map((item) => (
                  <PickedItem key={item.id} item={item} answer={answerOf(item.id)}
                    onChange={(patch) => { setFormError(''); setAnswers((current) => ({ ...current, [item.id]: { ...answerOf(item.id), ...patch } })); }} />
                ))}
                {form.canAskMore && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-dashed border-[var(--border-primary)] px-4 py-3">
                    <span className="text-sm text-[var(--text-secondary)]">Need something else?</span>
                    <button type="button" onClick={() => setAskMore(true)} className="apex-btn apex-btn-primary inline-flex items-center gap-2 rounded-control"><Plus size={14} /> Ask for one more asset</button>
                  </div>
                )}
              </div>
            ) : transfer ? blocks.map((block) => (
              <div key={block.key} className="space-y-3 rounded-control border border-[var(--border-primary)] bg-[var(--bg-secondary)] p-4">
                <h3 className="text-sm font-semibold text-[var(--text-primary)]">{typeLabel(block.type)} · {block.asset?.assetCode}</h3>
                <dl className="grid gap-4 sm:grid-cols-2">
                  <ReadField label="Brand / model" value={block.brandModel} />
                  <ReadField label="Serial number" value={block.serialNumber || null} />
                </dl>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="grid gap-1.5">
                    <span className="apex-label">Condition <span className="text-[var(--danger-text)]">*</span></span>
                    <select value={block.condition} onChange={(event) => updateBlock(block.key, { condition: event.target.value })} className="apex-input h-9 rounded-control px-3 text-sm">
                      {CONDITIONS.map((condition) => <option key={condition}>{condition}</option>)}
                    </select>
                  </label>
                  {isLaptopType(block.type) && (
                    <label className="flex items-center gap-2 self-end text-sm text-[var(--text-primary)] sm:min-h-9">
                      <input type="checkbox" checked={block.charger !== false} onChange={(event) => updateBlock(block.key, { charger: event.target.checked })} className="h-4 w-4 accent-[var(--accent)]" /> Charger given
                    </label>
                  )}
                  <div className="sm:col-span-2"><TextField label="Note" value={block.remark} onChange={(remark) => updateBlock(block.key, { remark })} placeholder="A scratch, a missing key…" maxLength={500} /></div>
                </div>
              </div>
            )) : (<>
            <p className="mb-3 text-sm text-[var(--text-secondary)]">
              {single ? 'Tick the type of asset, then find it by the Asset ID on its sticker.' : 'Tick every type of asset, then find each one by the Asset ID on its sticker.'}
            </p>
            {typesQuery.isLoading ? (
              <div className="flex flex-wrap gap-2">{[0, 1, 2, 3].map((i) => <span key={i} className="h-9 w-24 animate-pulse rounded-full bg-[var(--bg-tertiary)]" />)}</div>
            ) : typesQuery.isError ? (
              <p className="text-sm text-[var(--danger-text)]">Asset types could not load. <button type="button" className="font-medium underline" onClick={() => typesQuery.refetch()}>Try again</button></p>
            ) : (
              <div className="flex flex-wrap gap-2" role={single ? 'radiogroup' : 'group'} aria-label="Asset types">
                {shownTypes.map((type) => <TypeCircle key={type} label={typeLabel(type)} single={single} checked={tickedTypes.includes(type)} onToggle={() => toggleType(type)} />)}
                <TypeCircle label="Other" single={single} checked={tickedTypes.includes(OTHER)} onToggle={() => toggleType(OTHER)} />
              </div>
            )}

            {blocks.length > 0 && (
              <div className="mt-4 divide-y divide-[var(--border-subtle)] rounded-card border border-[var(--border-primary)]">
                {tickedTypes.map((type) => {
                  const typeBlocks = blocks.filter((block) => groupOf(block) === type);
                  return (
                    <div key={type} className="space-y-4 p-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{groupLabel(type)}</h3>
                        {!single && (
                          <button type="button" onClick={() => setBlocks((current) => [...current, newBlock(type)])} className="apex-btn apex-btn-ghost apex-btn-sm inline-flex items-center gap-1 rounded-control">
                            <Plus size={14} /> Add another {type === OTHER ? 'item' : typeLabel(type).toLowerCase()}
                          </button>
                        )}
                      </div>
                      {typeBlocks.map((block, index) => {
                        const note = block.asset ? availabilityNote(block.asset, form.purpose) : null;
                        return (
                          <div key={block.key} className="space-y-3 rounded-control bg-[var(--bg-secondary)] p-3">
                            {typeBlocks.length > 1 && (
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-[var(--text-secondary)]">{groupLabel(type)} {index + 1}</span>
                                <button type="button" aria-label={`Remove ${groupLabel(type).toLowerCase()} ${index + 1}`} onClick={() => setBlocks((current) => current.filter((item) => item.key !== block.key))} className="apex-btn apex-btn-ghost apex-btn-icon apex-btn-sm rounded-control"><Trash2 size={14} /></button>
                              </div>
                            )}
                            {mayKeep(block) && <OldItemChoice type={typeLabel(block.type)} code={block.asset!.assetCode} value={oldItemOf(block)}
                              onChange={(choice) => { setFormError(''); setOldItems((current) => ({ ...current, [block.asset!.id]: choice })); }} />}
                            {oldItemOf(block) === 'RETURN' && <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
                              {block.custom ? (
                                <TextField label="What is it?" value={block.type} onChange={(name) => updateBlock(block.key, { type: name })} required maxLength={60} placeholder="e.g. HDMI cable"
                                  hint={shownTypes.includes(block.type.trim().toUpperCase()) ? `${typeLabel(block.type.trim())} is in the list above. Tick it there to find it by Asset ID.` : undefined} />
                              ) : block.unlisted ? (
                                <div className="grid min-w-0 gap-1.5">
                                  <TextField label="Asset ID on the sticker" value={block.stickerCode} maxLength={40} placeholder="Leave empty if there is no sticker" hint="Only if the asset has a sticker."
                                    onChange={(stickerCode) => updateBlock(block.key, { stickerCode })} />
                                  <p className="text-xs text-[var(--warning-text)]">Not in Apex. HR will check it and add it before it counts as yours.</p>
                                  <button type="button" onClick={() => updateBlock(block.key, { unlisted: false, stickerCode: '' })} className="w-fit text-xs font-medium text-[var(--accent-text)] underline">Search the Apex list again</button>
                                </div>
                              ) : (
                                <div className="grid min-w-0 gap-1.5">
                                  <span className="apex-label">Asset ID <span className="text-[var(--danger-text)]">*</span></span>
                                  <AssetPicker formId={form.id} type={type} purpose={form.purpose} value={block.asset}
                                    onPick={(asset) => { if (pickedIds.has(asset.id) && block.asset?.id !== asset.id) { setFormError(`${asset.assetCode} is already on this form.`); return; } pick(block.key, asset); }}
                                    onUnlisted={(typed) => { setFormError(''); updateBlock(block.key, { unlisted: true, asset: null, stickerCode: typed.toUpperCase() }); }} />
                                  {note && <p className={`text-xs ${note.tone === 'ok' ? 'text-[var(--success-text)]' : 'text-[var(--warning-text)]'}`}>{note.text}</p>}
                                </div>
                              )}
                              <TextField label="Brand / model" value={block.brandModel} onChange={(brandModel) => updateBlock(block.key, { brandModel })} required />
                              <TextField label="Serial number" value={block.serialNumber} onChange={(serialNumber) => updateBlock(block.key, { serialNumber })} required={needsSerial(block)}
                                hint={needsSerial(block) ? 'It’s on the label underneath. HR uses it to find or add the asset.' : undefined} />
                              <label className="grid gap-1.5">
                                <span className="apex-label">Condition <span className="text-[var(--danger-text)]">*</span></span>
                                <select value={block.condition} onChange={(event) => updateBlock(block.key, { condition: event.target.value })} className="apex-input h-9 rounded-control px-3 text-sm">
                                  {CONDITIONS.map((condition) => <option key={condition}>{condition}</option>)}
                                </select>
                              </label>
                              <fieldset className="grid gap-1.5">
                                <legend className="apex-label mb-1.5">Ownership <span className="text-[var(--danger-text)]">*</span></legend>
                                <div className="flex flex-wrap gap-2">
                                  {([['OWNED', 'Company'], ['RENTED', 'Rental']] as const).map(([value, label]) => (
                                    <label key={value} className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-control border px-3 text-sm ${block.ownership === value ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
                                      <input type="radio" name={`ownership-${block.key}`} checked={block.ownership === value} onChange={() => updateBlock(block.key, { ownership: value, entityName: value === 'OWNED' ? 'Company' : (block.entityName === 'Company' ? '' : block.entityName) })} className="accent-[var(--accent)]" /> {label}
                                    </label>
                                  ))}
                                </div>
                              </fieldset>
                              {block.ownership === 'RENTED' && (
                                <label className="grid gap-1.5">
                                  <span className="apex-label">Company / entity <span className="text-[var(--danger-text)]">*</span></span>
                                  <select value={entityIsOther(block) ? OTHER : block.entityName} onChange={(event) => updateBlock(block.key, event.target.value === OTHER ? { otherEntity: true, entityName: '' } : { otherEntity: false, entityName: event.target.value })} className="apex-input h-9 rounded-control px-3 text-sm">
                                    <option value="">Choose the rental company</option>
                                    {ENTITIES.filter((entity) => entity !== 'Company').map((entity) => <option key={entity}>{entity}</option>)}
                                    <option value={OTHER}>Other</option>
                                  </select>
                                  {entityIsOther(block) && <input aria-label="Rental company name" placeholder="Type the company name" maxLength={60} value={block.entityName} onChange={(event) => updateBlock(block.key, { otherEntity: true, entityName: event.target.value })} className="apex-input h-9 rounded-control px-3 text-sm" />}
                                </label>
                              )}
                              <TextField label={isAssign ? 'Issue date' : 'Return date'} type="date" value={block.date} onChange={(date) => updateBlock(block.key, { date })} required />
                              {isLaptopType(type) && (
                                <fieldset className="grid gap-1.5">
                                  <legend className="apex-label mb-1.5">Charger {isAssign ? 'received' : 'returned'}</legend>
                                  <div className="inline-flex h-9 w-fit rounded-control border border-[var(--border-primary)] p-0.5">
                                    {[true, false].map((value) => (
                                      <button key={String(value)} type="button" aria-pressed={block.charger === value} onClick={() => updateBlock(block.key, { charger: value })}
                                        className={`rounded-control px-3 text-sm font-medium ${block.charger === value ? 'bg-[var(--accent)] text-white' : 'text-[var(--text-secondary)]'}`}>
                                        {value ? 'Yes' : 'No'}
                                      </button>
                                    ))}
                                  </div>
                                </fieldset>
                              )}
                              <div className="sm:col-span-2">
                                <TextField label="Note" value={block.remark} onChange={(remark) => updateBlock(block.key, { remark })} placeholder="A scratch, a missing key…" maxLength={500} />
                              </div>
                            </div>}
                          </div>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            )}

            </>)}
          </Section>

          {keepsAll ? (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {formError && <p role="alert" className="mr-auto text-sm text-[var(--danger-text)]">{formError}</p>}
              <button type="submit" disabled={submit.isPending} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{submit.isPending ? 'Saving…' : 'Save'}</button>
            </div>
          ) : (
          <Section title="Sign">
            <div className="space-y-4">
              {/* Not inside a wrapping <label>: a click on a list row would re-open the list. */}
              {transfer ? <ReadField label={isAssign ? 'Given by' : 'Given to'} value={other} /> : <div className="grid gap-1.5">
                <label htmlFor="asset-form-admin-name" className="apex-label">{isAssign ? 'Issued by' : 'Handed over to'} <span className="text-[var(--danger-text)]">*</span></label>
                <SearchableSelect id="asset-form-admin-name" value={issuedById} onChange={(event) => setIssuedById(event.target.value)} triggerClassName="apex-input h-9 rounded-control px-3 text-sm" disabled={issuersQuery.isLoading}>
                  <option value="">{issuersQuery.isLoading ? 'Loading…' : isAssign ? 'Who gave you the asset?' : 'Who took the asset back?'}</option>
                  {(issuersQuery.data ?? []).map((person) => <option key={person.id} value={person.id}>{person.name}</option>)}
                </SearchableSelect>
              </div>}
              <EmployeePhotoCamera label="Your photo" onChange={(next) => { setPhoto(next); if (next) setFormError(''); }} />
              <label className="flex cursor-pointer items-start gap-3 rounded-control border border-[var(--border-primary)] p-3">
                <input type="checkbox" checked={acknowledged} onChange={(event) => { setAcknowledged(event.target.checked); if (event.target.checked) setFormError(''); }} className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent)]" />
                <span className="text-sm text-[var(--text-primary)]">{form.acknowledgementPreview.replace('___', details.name.trim() || '(your name)')}</span>
              </label>
              {formError && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{formError}</p>}
              <div className="flex justify-end">
                <button type="submit" disabled={submit.isPending} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">
                  {submit.isPending ? 'Submitting…' : isAssign ? 'Submit form' : 'Submit handover'}
                </button>
              </div>
            </div>
          </Section>
          )}
        </form>
      )}

      {!canFill && items.length > 0 && (
        <Section title="Assets on this form">
          <div className="divide-y divide-[var(--border-subtle)] rounded-card border border-[var(--border-primary)]">
            {items.map((item) => <SubmittedItem key={item.id} item={transfer && item.outcome === 'RETURNED' ? { ...item, outcome: `Given to ${transfer.colleagueName}` } : item} isAssign={isAssign} showHolder={form.viewer.canManage} />)}
          </div>
        </Section>
      )}

      {form.acknowledgedAt && (
        <Section title="Signed">
          <dl className="grid gap-4 sm:grid-cols-2">
            <ReadField label="Signed with" value={signatureMethodLabel(form.signatureMethod)} />
            <ReadField label="Signed on" value={form.signedAt ? formatMoment(form.signedAt) : 'Not recorded'} />
            <ReadField label="Ticked in Apex by" value={form.recipientName} />
            <ReadField label="Ticked on" value={formatMoment(form.acknowledgedAt)} />
            <ReadField label="Form sent by" value={form.sentByName} />
            <ReadField label="Sent on" value={formatMoment(form.sentAt)} />
          </dl>
          {form.signatureMethod === 'PHOTO' && drawn && (
            <div className="mt-4"><SavedFormPhoto formId={form.id} photoId={drawn.id} takenAt={drawn.createdAt} label={`Photo of ${form.recipientName}`} /></div>
          )}
          {differences.length > 0 && (
            <ul className="mt-4 space-y-1 text-xs text-[var(--warning-text)]">
              {differences.map(([label, typed, profile]) => <li key={label}>{label}: typed “{typed}”, Apex profile says “{profile}”</li>)}
            </ul>
          )}
        </Section>
      )}

      {canReview && (
        <Section title="HR review">
          <p className="mb-4 text-sm text-[var(--text-secondary)]">
            {pendingItems.some(needsResolving) && `${form.recipientName} couldn't find ${pendingItems.filter(needsResolving).length === 1 ? 'one asset' : 'some assets'} in the Apex list. Link each to an asset in Apex, register it as new, or reject it. `}
            {transfer ? `If you don’t give it, the item stays with ${transfer.giverName} and both forms end.` : pendingItems.some((item) => !needsResolving(item)) && `Apex showed some assets as not free when ${form.recipientName} submitted. Assigning moves the asset to ${form.recipientName} and closes the old assignment.`}
          </p>
          <div className="space-y-3">
            {pendingItems.map((item) => needsResolving(item) ? (
              <div key={item.id} className="rounded-control bg-[var(--bg-secondary)] p-3">
                <ResolveUnregistered formId={form.id} purpose={form.purpose} item={item} answer={decisions[item.id]}
                  onChange={(patch) => setDecisions((current) => ({ ...current, [item.id]: { note: current[item.id]?.note ?? '', ...(patch.decision ? {} : current[item.id]), ...patch } }))} />
              </div>
            ) : (
              <div key={item.id} className="grid items-end gap-3 rounded-control bg-[var(--bg-secondary)] p-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[var(--text-primary)]">{item.assetCode} · {item.brandModel}</p>
                  <p className="text-xs text-[var(--warning-text)]">{item.response === 'NOT_RECEIVED' ? `${form.recipientName} says: ${item.employeeRemark}` : item.heldByName ? `Apex shows ${item.heldByName} has it` : `Apex status was ${item.priorAssetStatus.replaceAll('_', ' ').toLowerCase()}`}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {([['ASSIGN', item.response === 'NOT_RECEIVED' ? `Assign anyway` : `Assign to ${form.recipientName}`], ['REJECT', transfer ? 'Don’t give it' : item.response === 'NOT_RECEIVED' ? 'Take back to stock' : 'Reject']] as const).map(([value, label]) => (
                    <label key={value} className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-control border px-3 text-sm ${decisions[item.id]?.decision === value ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
                      <input type="radio" name={`decision-${item.id}`} checked={decisions[item.id]?.decision === value} onChange={() => setDecisions((current) => ({ ...current, [item.id]: { note: current[item.id]?.note ?? '', decision: value } }))} className="accent-[var(--accent)]" /> {label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
            <label className="grid gap-1.5">
              <span className="apex-label">Admin remark <span className="font-normal text-[var(--text-tertiary)]">(optional)</span></span>
              <textarea value={adminRemark} maxLength={500} rows={2} onChange={(event) => setAdminRemark(event.target.value)} className="apex-input rounded-control px-3 py-2 text-sm" />
            </label>
            <div className="flex justify-end">
              <button type="button" disabled={review.isPending} onClick={() => {
                for (const item of pendingItems) {
                  const gap = needsResolving(item) ? resolutionGap(item, decisions[item.id]) : !decisions[item.id]?.decision ? `Choose assign or reject for ${itemLabel(item)}.` : null;
                  if (gap) { toast.error(gap); return; }
                }
                review.mutate();
              }} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{review.isPending ? 'Saving…' : 'Save review'}</button>
            </div>
          </div>
        </Section>
      )}

      {isAssign && form.status === 'COMPLETED' && form.verifiedAt && (
        <Section title="HR review">
          <dl className="grid gap-4 sm:grid-cols-2">
            <ReadField label="Reviewed by" value={form.verifiedByName} />
            <ReadField label="Reviewed on" value={formatMoment(form.verifiedAt)} />
            <div className="sm:col-span-2"><ReadField label="Admin remark" value={form.adminRemark} /></div>
          </dl>
        </Section>
      )}

      {!isAssign && !transfer && (form.status === 'SUBMITTED' || form.status === 'COMPLETED') && (
        <Section title="Return details (filled by HR / admin)">
          {canVerify ? (
            <div className="space-y-4">
              {items.map((item) => {
                const check: Check = checks[item.id] ?? { condition: item.employeeCondition ?? 'Good' };
                const sendForRepair = check.needsRepair ?? (Boolean(form.forRepair) || check.condition.trim().toLowerCase() === 'damaged');
                const setCheck = (patch: Partial<Check>) => setChecks((current) => ({ ...current, [item.id]: { ...check, ...patch } }));
                if (needsResolving(item)) {
                  return (
                    <div key={item.id} className="space-y-3 rounded-control bg-[var(--bg-secondary)] p-3">
                      <ResolveUnregistered formId={form.id} purpose={form.purpose} item={item} answer={check}
                        onChange={(patch) => setCheck(patch.decision ? { decision: patch.decision, assetId: patch.assetId, linkCode: patch.linkCode, assetCode: undefined } : patch)} />
                      {check.decision && check.decision !== 'REJECT' && (
                        <div className="grid items-end gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
                          <label className="grid gap-1.5">
                            <span className="apex-label">Condition on receipt</span>
                            <select value={check.condition} onChange={(event) => setCheck({ condition: event.target.value })} className="apex-input h-9 rounded-control px-3 text-sm">
                              {[...new Set([...(item.employeeCondition ? [item.employeeCondition] : []), ...CONDITIONS])].map((condition) => <option key={condition}>{condition}</option>)}
                            </select>
                          </label>
                          <label className="inline-flex min-h-9 items-center gap-2 text-sm text-[var(--text-primary)]">
                            <input type="checkbox" checked={sendForRepair} onChange={(event) => setCheck({ needsRepair: event.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />
                            Send for repair
                          </label>
                        </div>
                      )}
                    </div>
                  );
                }
                return (
                  <div key={item.id} className="grid items-end gap-3 sm:grid-cols-[8rem_minmax(0,1fr)_auto]">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">{item.assetCode}</p>
                      {item.heldByName && <p className="text-xs text-[var(--warning-text)]">Apex showed {item.heldByName}</p>}
                    </div>
                    <label className="grid gap-1.5">
                      <span className="apex-label">Condition on receipt</span>
                      <select value={check.condition} onChange={(event) => setCheck({ condition: event.target.value })} className="apex-input h-9 rounded-control px-3 text-sm">
                        {[...new Set([...(item.employeeCondition ? [item.employeeCondition] : []), ...CONDITIONS])].map((condition) => <option key={condition}>{condition}</option>)}
                      </select>
                    </label>
                    <label className="inline-flex min-h-9 items-center gap-2 text-sm text-[var(--text-primary)]">
                      <input type="checkbox" checked={sendForRepair} onChange={(event) => setCheck({ needsRepair: event.target.checked })} className="h-4 w-4 accent-[var(--accent)]" />
                      Send for repair
                    </label>
                  </div>
                );
              })}
              <label className="grid gap-1.5">
                <span className="apex-label">Admin remark <span className="font-normal text-[var(--text-tertiary)]">(optional)</span></span>
                <textarea value={adminRemark} maxLength={500} rows={2} onChange={(event) => setAdminRemark(event.target.value)} className="apex-input rounded-control px-3 py-2 text-sm" />
              </label>
              <p className="text-xs text-[var(--text-secondary)]">Received and verified by {user?.name}. Checking in closes each assignment and makes the asset available again, or sends it to Repairs.</p>
              <div className="flex justify-end">
                <button type="button" disabled={verify.isPending} onClick={() => {
                  const gap = items.filter(needsResolving).map((item) => resolutionGap(item, checks[item.id])).find(Boolean);
                  if (gap) { toast.error(gap); return; }
                  verify.mutate();
                }} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{verify.isPending ? 'Saving…' : 'Check in assets'}</button>
              </div>
            </div>
          ) : form.verifiedAt ? (
            <dl className="grid gap-4 sm:grid-cols-2">
              <ReadField label="Received & verified by" value={form.verifiedByName} />
              <ReadField label="Checked in" value={formatMoment(form.verifiedAt)} />
              <div className="sm:col-span-2"><ReadField label="Admin remark" value={form.adminRemark} /></div>
            </dl>
          ) : (
            <p className="text-sm text-[var(--text-secondary)]">HR will check the assets in when they receive them.</p>
          )}
        </Section>
      )}

      <Section title="Signed copies">
        {form.status !== 'CANCELLED' && !form.acknowledgedAt && form.viewer.isRecipient && (
          <p className="mb-3 text-sm text-[var(--text-secondary)]">Prefer paper? Use “Download / print form”, sign it, and upload a photo or scan here.</p>
        )}
        <SignedCopies formId={form.id} documents={form.documents ?? []} canUpload={form.status !== 'CANCELLED'} onChanged={refresh} />
        {!form.acknowledgedAt && form.signedAt && <p className="mt-3 text-xs text-[var(--text-secondary)]">Signed: {signatureMethodLabel(form.signatureMethod)} on {formatMoment(form.signedAt)}</p>}
      </Section>

      {form.viewer.canManage && form.status === 'SIGNED_COPY_RECEIVED' && (
        <SignedCopyCheck held={heldItems(form)} recipientName={form.recipientName} remark={adminRemark} onRemark={setAdminRemark}
          busy={completeFromCopy.isPending} onComplete={() => completeFromCopy.mutate()} />
      )}

      {form.viewer.canManage && (
        <section className="apex-card rounded-card p-4 sm:p-6">
          <h2 className="mb-3 text-base font-semibold text-[var(--text-primary)]">Your signature on printed forms</h2>
          <SavedSignatureControl use={useSavedSignature} onUse={setUseSavedSignature}
            canUse={isAwaitingEmployee(form.status) || Boolean(user?.id && form.issuedById === user.id)} />
        </section>
      )}

      </div>
      </div>

      <SheetPrintArea><AssetFormSheet data={sheet} /></SheetPrintArea>

      {askMore && <AskMoreDialog formId={form.id} types={typesQuery.data ?? []} onClose={() => setAskMore(false)} />}

      {confirmCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[rgba(15,23,42,0.4)] p-4">
          <div role="alertdialog" aria-modal="true" aria-labelledby="cancel-form-title" className="apex-modal w-full max-w-[400px] rounded-panel p-6">
            <h2 id="cancel-form-title" className="text-base font-semibold text-[var(--text-primary)]">Cancel form {form.formCode}?</h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">{form.recipientName} won&apos;t be able to fill it in. You can send a new form later.</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" autoFocus onClick={() => setConfirmCancel(false)} className="apex-btn apex-btn-secondary rounded-control">Keep form</button>
              <button type="button" disabled={cancel.isPending} onClick={() => cancel.mutate()} className="apex-btn apex-btn-danger rounded-control disabled:opacity-50">{cancel.isPending ? 'Cancelling…' : 'Cancel form'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/** An asset HR picked for the employee: read-only details, and "correct" or "something is wrong". */
function PickedItem({ item, answer, onChange }: { item: AssetFormItem; answer: Answer; onChange: (patch: Partial<Answer>) => void }) {
  const choice = (ok: boolean, label: string) => (
    <button type="button" aria-pressed={answer.ok === ok} onClick={() => onChange({ ok })}
      className={`rounded-control px-3 text-sm font-medium ${answer.ok === ok ? 'bg-[var(--accent)] text-white' : 'text-[var(--accent-text)]'}`}>
      {label}
    </button>
  );
  return (
    <div className={`space-y-3 rounded-control border p-4 ${answer.ok ? 'border-[var(--border-primary)] bg-[var(--bg-secondary)]' : 'border-[var(--warning-text)] bg-[var(--warning-bg)]'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{typeLabel(item.assetTypeName)} · {item.assetCode}</h3>
        <div className="inline-flex h-9 rounded-control border border-[var(--accent)] p-0.5" role="group" aria-label={`Is ${item.assetCode} correct?`}>
          {choice(true, 'Correct')}
          {choice(false, 'Something is wrong')}
        </div>
      </div>
      <dl className="grid gap-4 sm:grid-cols-2">
        <ReadField label="Brand / model" value={item.brandModel} />
        <ReadField label="Specification" value={item.specification} />
        <ReadField label="Serial number" value={item.serialNumber} />
        <ReadField label="Ownership" value={item.ownership === 'RENTED' ? `Rental · ${item.entityName ?? '—'}` : 'Company'} />
        <ReadField label="Issue date" value={formatDay(item.issueDate)} />
        <ReadField label="Condition" value={item.conditionAtIssue} />
        {isLaptopType(item.assetTypeName) && <ReadField label="Charger" value={item.chargerIncluded === null ? '—' : item.chargerIncluded ? 'Yes' : 'No'} />}
      </dl>
      {!answer.ok && (
        <label className="grid gap-1.5">
          <span className="apex-label">What is wrong? <span className="text-[var(--danger-text)]">*</span></span>
          <textarea value={answer.remark} maxLength={500} rows={2} onChange={(event) => onChange({ remark: event.target.value })}
            placeholder="Different serial number, not received, damaged…" className="apex-input rounded-control px-3 py-2 text-sm" />
        </label>
      )}
    </div>
  );
}

/** "Ask for one more asset": goes to HR on the same asset ticket. */
function AskMoreDialog({ formId, types, onClose }: { formId: string; types: string[]; onClose: () => void }) {
  const [other, setOther] = useState('');
  const [assetType, setAssetType] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const ask = useMutation({
    mutationFn: () => r<{ line: string }>(api.post(`/asset-tickets/from-form/${formId}/extra`, { ...(assetType === OTHER ? { assetType: other.trim(), custom: true } : { assetType }), quantity, reason })),
    onSuccess: (result) => { toast.success(`Sent to HR: ${result.line}`); onClose(); },
    onError: (failure) => setError(errorText(failure, 'Could not send the request.')),
  });
  const submit = () => {
    if (!assetType) return setError('Choose the asset type.');
    if (assetType === OTHER && !other.trim()) return setError('Type what item you need.');
    if (!reason.trim()) return setError('Say why you need it.');
    setError('');
    ask.mutate();
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[rgba(15,23,42,0.4)] sm:items-center sm:p-6"
      onKeyDown={(event) => { if (event.key === 'Escape') onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="ask-more-title" className="apex-modal w-full max-w-[440px] rounded-panel">
        <div className="border-b border-[var(--border-subtle)] px-6 py-4">
          <h2 id="ask-more-title" className="text-base font-semibold text-[var(--text-primary)]">Ask for one more asset</h2>
        </div>
        <div className="space-y-4 px-6 py-5">
          <div className="grid grid-cols-[minmax(0,1fr)_6rem] gap-3">
            <label className="grid gap-1.5">
              <span className="apex-label">Asset type <span className="text-[var(--danger-text)]">*</span></span>
              <select autoFocus value={assetType} onChange={(event) => setAssetType(event.target.value)} className="apex-input h-9 rounded-control px-3 text-sm">
                <option value="">Choose…</option>
                {types.map((type) => <option key={type} value={type}>{typeLabel(type)}</option>)}
                <option value={OTHER}>Other</option>
              </select>
            </label>
            <label className="grid gap-1.5">
              <span className="apex-label">Quantity</span>
              <input type="number" min={1} max={5} value={quantity} onChange={(event) => setQuantity(Math.max(1, Math.min(5, Number(event.target.value) || 1)))} className="apex-input h-9 rounded-control px-3 text-sm tabular-nums" />
            </label>
          </div>
          {assetType === OTHER && <TextField label="What item do you need?" value={other} onChange={setOther} required maxLength={60} placeholder="e.g. HDMI cable" />}
          <label className="grid gap-1.5">
            <span className="apex-label">Why do you need it? <span className="text-[var(--danger-text)]">*</span></span>
            <textarea value={reason} maxLength={300} rows={3} onChange={(event) => setReason(event.target.value)} className="apex-input rounded-control px-3 py-2 text-sm" />
          </label>
          {error && <p role="alert" className="flex items-start gap-2 text-sm text-[var(--danger-text)]"><AlertCircle size={16} className="mt-0.5 shrink-0" />{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--border-subtle)] px-6 py-4">
          <button type="button" onClick={onClose} className="apex-btn rounded-control border border-[var(--accent)] bg-transparent text-[var(--accent-text)] hover:bg-[var(--accent-subtle)]">Cancel</button>
          <button type="button" disabled={ask.isPending} onClick={submit} className="apex-btn apex-btn-primary rounded-control disabled:opacity-50">{ask.isPending ? 'Sending…' : 'Send to HR'}</button>
        </div>
      </div>
    </div>
  );
}

/** One asset as the employee submitted it. */
/**
 * HR's choice for an asset the employee couldn't find in Apex: link it to an
 * asset already in Apex, register it as a new asset, or reject it.
 */
function ResolveUnregistered({ formId, purpose, item, answer, onChange }: {
  formId: string; purpose: AssetForm['purpose']; item: AssetFormItem; answer: Resolution | undefined; onChange: (patch: Resolution) => void;
}) {
  const type = (item.assetTypeName ?? 'OTHER').toUpperCase();
  const nextCode = useQuery({
    queryKey: ['asset-form-next-code', formId, type],
    queryFn: () => r<{ assetCode: string | null }>(api.get(`/asset-forms/${formId}/next-code`, { params: { type } })),
    enabled: answer?.decision === 'REGISTER', staleTime: 0,
  });
  const suggested = nextCode.data?.assetCode ?? null;
  const options = [
    ['LINK', 'Link to an asset in Apex'],
    ['REGISTER', 'Register as new asset'],
    ['REJECT', 'Reject'],
  ] as const;
  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[var(--text-primary)]">{itemLabel(item)} · {item.brandModel}</p>
        <p className="text-xs text-[var(--text-secondary)]">
          {typeLabel(item.assetTypeName)} · Sticker: {item.enteredAssetCode ?? 'none'} · Serial: {item.serialNumber ?? 'not given'}
        </p>
        {item.suggestedAssetCode
          ? <p className="text-xs text-[var(--warning-text)]">The serial number matches {item.suggestedAssetCode} in Apex. It may be the same asset.</p>
          : <p className="text-xs text-[var(--text-tertiary)]">{item.serialNumber ? 'No asset in Apex has this serial number.' : 'No serial number was given.'}</p>}
      </div>
      <div className="flex flex-wrap gap-2" role="radiogroup" aria-label={`What to do with ${itemLabel(item)}`}>
        {options.map(([value, label]) => (
          <label key={value} className={`inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-control border px-3 text-sm ${answer?.decision === value ? 'border-[var(--accent)] bg-[var(--accent-subtle)] text-[var(--accent-text)]' : 'border-[var(--border-primary)] bg-[var(--surface-card)]'}`}>
            <input type="radio" name={`resolve-${item.id}`} checked={answer?.decision === value} className="accent-[var(--accent)]"
              onChange={() => onChange(value === 'LINK' && !answer?.assetId && item.suggestedAssetId
                ? { decision: value, assetId: item.suggestedAssetId, linkCode: item.suggestedAssetCode ?? undefined }
                : { decision: value })} /> {label}
          </label>
        ))}
      </div>
      {answer?.decision === 'LINK' && (
        <div className="grid max-w-sm gap-1.5">
          <span className="apex-label">Apex asset <span className="text-[var(--danger-text)]">*</span></span>
          <AssetPicker formId={formId} type={(item.assetTypeName ?? 'OTHER').toUpperCase()} purpose={purpose}
            value={answer.assetId && answer.linkCode ? { id: answer.assetId, assetCode: answer.linkCode } : null}
            onPick={(asset) => onChange({ assetId: asset.id, linkCode: asset.assetCode })} placeholder="Search by Asset ID or serial" />
          <span className="text-xs text-[var(--text-tertiary)]">{purpose === 'ASSIGN' ? 'If Apex shows someone else holding it, that assignment is closed.' : 'Checking in closes its open assignment.'}</span>
        </div>
      )}
      {answer?.decision === 'REGISTER' && (
        <div className="max-w-sm">
          <TextField label="Asset ID for Apex" required={!suggested && !nextCode.isLoading} maxLength={40} value={answer.assetCode ?? ''}
            onChange={(assetCode) => onChange({ assetCode: assetCode.toUpperCase() })} placeholder={suggested ?? (nextCode.isLoading ? 'Finding the next ID…' : 'e.g. L-61')}
            hint={[
              suggested ? `Leave empty to give it ${suggested}.` : nextCode.isLoading ? undefined : 'This type has no ID prefix yet, so type the Asset ID.',
              item.enteredAssetCode ? `The sticker says ${item.enteredAssetCode}; type it to keep that ID.` : undefined,
              purpose === 'ASSIGN' ? 'Apex creates the asset from what the employee typed and assigns it to them. Add cost and vendor later in Assets.' : 'Apex creates the asset from what the employee typed and puts it in stock.',
            ].filter(Boolean).join(' ')} />
        </div>
      )}
    </div>
  );
}

function SubmittedItem({ item, isAssign, showHolder }: { item: AssetFormItem; isAssign: boolean; showHolder: boolean }) {
  const outcome = outcomeLabel(item.outcome);
  const tone = item.outcome === 'ASSIGNED' || item.outcome === 'RETURNED' || item.outcome?.startsWith('Given to') ? 'apex-badge-success'
    : item.outcome === 'PENDING_REVIEW' || item.outcome === 'SENT_TO_REPAIR' ? 'apex-badge-warning'
      : item.outcome === 'REJECTED' ? 'apex-badge-danger' : 'apex-badge-neutral';
  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-[var(--text-primary)]">{typeLabel(item.assetTypeName)} · {itemLabel(item)}</h3>
        {outcome && <span className={`${tone} px-2 py-0.5 text-caption font-semibold`}>{outcome}</span>}
      </div>
      <dl className="grid gap-4 sm:grid-cols-2">
        <ReadField label="Asset ID" value={item.assetCode ?? 'Not in Apex yet'} />
        {item.unregistered && <ReadField label="Asset ID on the sticker" value={item.enteredAssetCode ?? 'No sticker'} />}
        <ReadField label="Brand / model" value={item.brandModel} />
        <ReadField label="Serial number" value={item.serialNumber} />
        <ReadField label="Ownership" value={item.ownership === 'RENTED' ? `Rental · ${item.entityName ?? '—'}` : 'Company'} />
        <ReadField label="Condition" value={item.employeeCondition ?? item.conditionAtIssue} />
        <ReadField label={isAssign ? 'Issue date' : 'Return date'} value={formatDay(isAssign ? item.issueDate : item.returnDate)} />
        {isLaptopType(item.assetTypeName) && <ReadField label="Charger" value={item.chargerIncluded === null ? '—' : item.chargerIncluded ? 'Yes' : 'No'} />}
        {item.verifiedCondition && <ReadField label="HR note" value={item.verifiedCondition} />}
        {item.employeeRemark && <div className="sm:col-span-2"><ReadField label="Employee note" value={item.employeeRemark} /></div>}
      </dl>
      {showHolder && item.heldByName && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--warning-text)]"><AlertTriangle size={12} /> When submitted, Apex showed {item.heldByName} as holding this asset.</p>
      )}
      {item.unregistered && (
        <p className="flex items-center gap-1.5 text-xs text-[var(--text-secondary)]"><Info size={12} />
          {item.assetId ? 'This asset was not in the Apex list when the form was submitted; HR added it.' : 'Not in the Apex list. HR will check it and add it to Apex.'}
        </p>
      )}
    </div>
  );
}
