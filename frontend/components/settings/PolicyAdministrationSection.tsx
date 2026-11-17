'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, BookOpenCheck, LockKeyhole, Plus, Search, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { settingsApi } from '@/lib/api';

type Part = { number: string; title: string; text: string };
type Section = { number: string; title: string; parts: Part[] };
type Content = { rules?: string[]; process?: string[]; examples?: string[]; documentSections?: Section[]; body?: string };
type Revision = { version: number; status: string; title: string; summary: string; guidance: string; owner: string; content: Content; effectiveFrom: string | null };
type Item = { key: string; title?: string; summary?: string; guidance?: string; owner?: string; state?: string; version?: number; custom?: boolean; archived?: boolean; rules?: string[]; process?: string[]; examples?: string[]; documentSections?: Section[]; published: Revision | null; draft: Revision | null; history?: Revision[] };
type Administration = { company: Item[]; canEditCompany: boolean };
type Form = { title: string; summary: string; guidance: string; owner: string; content: Content };

const blankForm: Form = { title: '', summary: '', guidance: '', owner: '', content: { body: '' } };
function formFor(item: Item | null): Form {
  if (!item) return structuredClone(blankForm);
  const current = item.draft ?? item.published;
  return {
    title: current?.title ?? item.title ?? '',
    summary: current?.summary ?? item.summary ?? '',
    guidance: current?.guidance ?? item.guidance ?? item.summary ?? '',
    owner: current?.owner ?? item.owner ?? '',
    content: structuredClone(current?.content ?? (item.documentSections ? { documentSections: item.documentSections } : { rules: item.rules ?? [], process: item.process ?? [], examples: item.examples ?? [] })),
  };
}
const splitLines = (value: string) => value.split('\n').map((line) => line.trim()).filter(Boolean);

export function PolicyAdministrationSection({ onBack }: { onBack: () => void }) {
  const queryClient = useQueryClient();
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [edits, setEdits] = useState<Record<string, { baseline: string; value: Form }>>({});
  const [effectiveFrom, setEffectiveFrom] = useState(() => new Date().toLocaleDateString('en-CA'));
  const { data, isLoading, isError, refetch } = useQuery<Administration>({ queryKey: ['settings', 'policy-administration'], queryFn: settingsApi.getPolicyAdministration });
  const items = data?.company ?? [];
  const selected = items.find((item) => item.key === selectedKey) ?? items[0] ?? null;
  const canEdit = data?.canEditCompany;
  const baseline = formFor(selected);
  const baselineKey = JSON.stringify(baseline);
  const edited = selected ? edits[selected.key] : null;
  const form = edited?.baseline === baselineKey
    ? edited.value
    : baseline;
  const hasUnsavedChanges = JSON.stringify(form) !== baselineKey;
  const visibleItems = items.filter((item) => {
    const text = `${item.draft?.title ?? item.published?.title ?? item.title ?? ''} ${item.key}`.toLowerCase();
    return text.includes(search.toLowerCase());
  });
  const setForm = (update: (current: Form) => Form) => {
    if (selected) setEdits((current) => ({ ...current, [selected.key]: { baseline: baselineKey, value: update(form) } }));
  };

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['settings', 'policy-administration'] });
  const save = useMutation({
    mutationFn: async () => {
      const key = selected?.key;
      if (!key) throw new Error('Choose a policy');
      await settingsApi.savePolicyDraft(key, { domain: 'COMPANY', ...form });
      return key;
    },
    onSuccess: (key) => { toast.success('Draft saved'); setSelectedKey(key); setEdits((current) => { const next = { ...current }; delete next[key]; return next; }); refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not save draft'),
  });
  const publish = useMutation({
    mutationFn: () => settingsApi.publishPolicyDraft(selected!.key, effectiveFrom),
    onSuccess: () => { toast.success('Policy version published'); refresh(); queryClient.invalidateQueries({ queryKey: ['settings', 'my-policy-center'] }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not publish policy'),
  });
  const create = useMutation({
    mutationFn: async () => {
      const key = `company-custom-${crypto.randomUUID()}`;
      await settingsApi.savePolicyDraft(key, { domain: 'COMPANY', title: 'New company policy', summary: 'Describe this policy.', guidance: 'Read this policy before acknowledging it.', owner: 'People Operations', content: { rules: ['Replace this with the approved rule.'], process: [], examples: [] } });
      return key;
    },
    onSuccess: (key) => { setSelectedKey(key); toast.success('New policy draft created'); refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not create policy'),
  });
  const archive = useMutation({
    mutationFn: () => settingsApi.archiveCompanyPolicy(selected!.key),
    onSuccess: () => { toast.success('Policy archived'); setSelectedKey(null); refresh(); queryClient.invalidateQueries({ queryKey: ['settings', 'my-policy-center'] }); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not archive policy'),
  });
  const discard = useMutation({
    mutationFn: () => settingsApi.discardCompanyDraft(selected!.key),
    onSuccess: () => { toast.success('Draft discarded'); setSelectedKey(null); refresh(); },
    onError: (error: any) => toast.error(error?.response?.data?.message ?? error?.message ?? 'Could not discard draft'),
  });

  const setLines = (key: 'rules' | 'process' | 'examples', value: string) => setForm((old) => ({ ...old, content: { ...old.content, [key]: splitLines(value) } }));
  const setPart = (sectionIndex: number, partIndex: number, text: string) => setForm((old) => {
    const sections = structuredClone(old.content.documentSections ?? []);
    sections[sectionIndex].parts[partIndex].text = text;
    return { ...old, content: { documentSections: sections } };
  });
  const editSections = (update: (sections: Section[]) => Section[]) => setForm((old) => ({ ...old, content: { documentSections: update(structuredClone(old.content.documentSections ?? [])) } }));
  const addSection = () => editSections((sections) => [...sections, { number: String(sections.length + 1), title: 'New section', parts: [{ number: '', title: 'Guidance', text: 'Add the approved policy text.' }] }]);
  const removeSection = (index: number) => editSections((sections) => sections.filter((_, position) => position !== index));
  const addPart = (index: number) => editSections((sections) => { sections[index].parts.push({ number: String(sections[index].parts.length + 1), title: 'New topic', text: 'Add the approved policy text.' }); return sections; });
  const removePart = (sectionIndex: number, partIndex: number) => editSections((sections) => { sections[sectionIndex].parts.splice(partIndex, 1); return sections; });
  const renameSection = (index: number, field: 'number' | 'title', value: string) => editSections((sections) => { sections[index][field] = value; return sections; });
  const renamePart = (sectionIndex: number, partIndex: number, field: 'number' | 'title', value: string) => editSections((sections) => { sections[sectionIndex].parts[partIndex][field] = value; return sections; });

  if (isLoading) return <div className="apex-card p-8" aria-busy="true">Loading policy administration…</div>;
  if (isError || !data) return <div className="apex-card p-8" role="alert">Policy administration is unavailable. <button onClick={() => refetch()} className="apex-btn apex-btn-secondary ml-3">Try again</button></div>;
  return <section className="space-y-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)]">Policy library</p>
        <h1 className="mt-1 text-xl font-semibold text-[var(--text-primary)]">Manage company policies</h1>
        <p className="mt-1 text-sm text-[var(--text-secondary)]">Edit the wording employees read. Publishing creates a new version; it does not change attendance, leave, payroll or ticket logic.</p>
      </div>
      <button type="button" onClick={onBack} className="apex-btn apex-btn-secondary inline-flex min-h-11 items-center gap-2"><ArrowLeft size={16} />Back to policies</button>
    </header>
    <div className="grid min-w-0 gap-5 xl:grid-cols-[290px_minmax(0,1fr)]">
      <aside className="apex-card h-fit p-3">
        {canEdit && <button type="button" onClick={() => create.mutate()} disabled={create.isPending} className="apex-btn apex-btn-secondary mb-3 inline-flex w-full items-center justify-center gap-2 disabled:opacity-50"><Plus size={15} />{create.isPending ? 'Creating…' : 'Add company policy'}</button>}
        <div className="relative mb-3"><Search size={16} className="absolute left-3 top-3 text-[var(--text-tertiary)]" /><input value={search} onChange={(event) => setSearch(event.target.value)} className="apex-input w-full pl-9" placeholder="Find a policy" aria-label="Find a policy" /></div>
        <div className="max-h-[65vh] space-y-1 overflow-y-auto">
          {visibleItems.map((item) => <button key={item.key} type="button" onClick={() => setSelectedKey(item.key)} className="w-full rounded-lg px-3 py-2.5 text-left hover:bg-[var(--accent-subtle)]" style={{ backgroundColor: selected?.key === item.key ? 'var(--accent-subtle)' : undefined }}>
            <span className="block text-sm font-medium text-[var(--text-primary)]">{item.draft?.title ?? item.published?.title ?? item.title}</span>
            <span className="mt-1 block text-xs text-[var(--text-secondary)]">{item.archived ? 'Archived' : item.draft ? `Draft v${item.draft.version}` : item.published ? `Published v${item.published.version}` : item.state === 'HOLD' ? 'Awaiting authorization' : 'Catalog version'}</span>
          </button>)}
          {visibleItems.length === 0 && <p className="p-3 text-sm text-[var(--text-secondary)]">No matching company policies.</p>}
        </div>
      </aside>
      <div className="apex-card min-w-0 p-5 sm:p-6">
        {!selected ? <div className="py-12 text-center text-sm text-[var(--text-secondary)]">Select a policy to review its content.</div> : <div className="space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div><p className="text-xs font-semibold uppercase tracking-widest text-[var(--accent)]">Company policy</p><h2 className="mt-1 text-lg font-semibold text-[var(--text-primary)]">{selected?.title}</h2></div>
            {!canEdit && <span className="inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs text-[var(--text-secondary)]"><LockKeyhole size={14} />Read only</span>}
          </div>
          {selected?.state === 'HOLD' && !selected.custom && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This policy can be prepared as a draft, but publication requires separate formal authorization.</p>}
          {selected.archived && <p className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This policy is archived. Save and publish a new version to restore it.</p>}
          <div className="grid gap-4 sm:grid-cols-2">
            {([['title', 'Title'], ['owner', 'Policy owner'], ['summary', 'Short summary'], ['guidance', 'Employee guidance']] as const).map(([key, label]) => <label key={key} className={key === 'summary' || key === 'guidance' ? 'sm:col-span-2' : ''}><span className="apex-label">{label}</span><textarea rows={key === 'summary' || key === 'guidance' ? 2 : 1} value={form[key]} disabled={!canEdit} onChange={(event) => setForm((old) => ({ ...old, [key]: event.target.value }))} className="apex-input mt-1 w-full resize-y disabled:opacity-70" /></label>)}
          </div>
          {form.content.documentSections ? <div className="space-y-5"><div className="flex items-center justify-between gap-3"><h3 className="font-semibold text-[var(--text-primary)]">Document sections</h3>{canEdit && <button type="button" onClick={addSection} className="apex-btn apex-btn-secondary inline-flex items-center gap-1.5"><Plus size={15} />Add section</button>}</div>{form.content.documentSections.map((section, sectionIndex) => <section key={sectionIndex} className="rounded-xl border border-[var(--border-subtle)] p-4"><div className="flex flex-wrap items-center gap-2"><input aria-label="Section number" className="apex-input w-20" value={section.number} disabled={!canEdit} onChange={(event) => renameSection(sectionIndex, 'number', event.target.value)} /><input aria-label="Section title" className="apex-input min-w-48 flex-1" value={section.title} disabled={!canEdit} onChange={(event) => renameSection(sectionIndex, 'title', event.target.value)} />{canEdit && <button type="button" aria-label="Remove section" title="Remove section" onClick={() => removeSection(sectionIndex)} disabled={form.content.documentSections?.length === 1} className="apex-btn apex-btn-secondary disabled:opacity-40"><Trash2 size={15} /></button>}</div><div className="mt-3 space-y-3">{section.parts.map((part, partIndex) => <div key={`${sectionIndex}-${partIndex}`} className="rounded-lg border border-[var(--border-subtle)] p-3"><div className="flex flex-wrap gap-2"><input aria-label="Topic number" className="apex-input w-20" value={part.number} disabled={!canEdit} onChange={(event) => renamePart(sectionIndex, partIndex, 'number', event.target.value)} /><input aria-label="Topic title" className="apex-input min-w-40 flex-1" value={part.title} disabled={!canEdit} onChange={(event) => renamePart(sectionIndex, partIndex, 'title', event.target.value)} />{canEdit && <button type="button" aria-label="Remove topic" title="Remove topic" onClick={() => removePart(sectionIndex, partIndex)} className="apex-btn apex-btn-secondary"><Trash2 size={15} /></button>}</div><label className="mt-2 block"><span className="apex-label">Policy text</span><textarea rows={Math.min(12, Math.max(4, Math.ceil(part.text.length / 110)))} value={part.text} disabled={!canEdit} onChange={(event) => setPart(sectionIndex, partIndex, event.target.value)} className="apex-input mt-1 w-full resize-y disabled:opacity-70" /></label></div>)}{canEdit && <button type="button" onClick={() => addPart(sectionIndex)} className="apex-btn apex-btn-secondary inline-flex items-center gap-1.5"><Plus size={15} />Add topic</button>}</div></section>)}</div>
              : <div className="grid gap-4">{(['rules', 'process', 'examples'] as const).map((key) => <label key={key}><span className="apex-label">{key === 'process' ? 'How it works' : key[0].toUpperCase() + key.slice(1)} · one item per line</span><textarea rows={6} value={(form.content[key] ?? []).join('\n')} disabled={!canEdit} onChange={(event) => setLines(key, event.target.value)} className="apex-input mt-1 w-full resize-y disabled:opacity-70" /></label>)}</div>}
          {canEdit && <div className="flex flex-wrap items-end gap-3 border-t border-[var(--border-subtle)] pt-5">
            <button type="button" disabled={save.isPending} onClick={() => save.mutate()} className="apex-btn-primary min-h-11 px-5 disabled:opacity-50">{save.isPending ? 'Saving…' : 'Save draft'}</button>
            {selected?.draft && <><label><span className="apex-label">Effective date</span><input type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} className="apex-input mt-1" /></label><button type="button" disabled={publish.isPending || selected.state === 'HOLD' && !selected.custom || hasUnsavedChanges} onClick={() => publish.mutate()} className="apex-btn apex-btn-secondary min-h-11 disabled:opacity-50">{publish.isPending ? 'Publishing…' : `Publish v${selected.draft.version}`}</button></>}
            {selected.custom && selected.published && !selected.archived && !selected.draft && <button type="button" onClick={() => { if (window.confirm('Archive this company policy? Employees will no longer see it in the current library.')) archive.mutate(); }} disabled={archive.isPending} className="apex-btn apex-btn-secondary min-h-11 disabled:opacity-50">{archive.isPending ? 'Archiving…' : 'Archive policy'}</button>}
            {selected.custom && selected.draft && !selected.published && <button type="button" onClick={() => discard.mutate()} disabled={discard.isPending} className="apex-btn apex-btn-secondary min-h-11 disabled:opacity-50">{discard.isPending ? 'Discarding…' : 'Discard draft'}</button>}
            <p className="w-full text-xs text-[var(--text-secondary)]">{hasUnsavedChanges && selected?.draft ? 'Save your latest changes before publishing. ' : ''}A new version needs a fresh employee acknowledgement once effective.</p>
          </div>}
          {!!selected.history?.length && <div className="border-t border-[var(--border-subtle)] pt-5"><h3 className="font-semibold text-[var(--text-primary)]">Published versions</h3><ul className="mt-3 space-y-2 text-sm">{selected.history.map((version) => <li key={version.version} className="flex flex-wrap justify-between gap-2"><span>Version {version.version} · {version.title}</span><span className="text-[var(--text-secondary)]">Effective {version.effectiveFrom?.slice(0, 10) ?? '—'}</span></li>)}</ul></div>}
        </div>}
      </div>
    </div>
    <p className="flex items-center gap-2 text-xs text-[var(--text-tertiary)]"><BookOpenCheck size={14} />Policy wording is versioned separately from operational settings.</p>
  </section>;
}
