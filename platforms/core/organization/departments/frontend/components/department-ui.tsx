'use client';

// Departments (canvas page 20, agreed 2026-11-29/30): the pieces both
// department screens share. The department profile photo (or its initials),
// a person's avatar, the New / Edit department pop-up, the Delete department
// pop-up and the page states. Theme tokens only, so the dark theme works.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Building2, Check, Pencil, Trash2, Upload, X, ShieldAlert } from 'lucide-react';
import { BackButton, PeoplePopup, peopleBtn } from '@apex/shared-ui';
import { departmentsApi } from '../api';

/** Two initials ("AI and R&D" -> "AR", "Pratik Sambherao" -> "PS"). */
export function initialsOf(name?: string | null, fallback = 'U'): string {
  const initials = String(name ?? '')
    .replace(/[&/.,()'’+-]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((part) => part && !['and', 'of', 'the'].includes(part.toLowerCase()))
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join('')
    .toUpperCase();
  return initials || fallback;
}

/** The department's profile photo, or its initials on a soft blue circle. */
export function DepartmentPhoto({ name, photoUrl, size = 72 }: { name: string; photoUrl?: string | null; size?: number }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [photoUrl]);
  const style = { width: size, height: size, fontSize: Math.round(size * 0.3) };
  if (photoUrl && !failed) {
    return <img src={photoUrl} alt={`${name} photo`} onError={() => setFailed(true)} style={style} className="shrink-0 rounded-full border-[1.5px] border-[var(--apex-line,#C9D6EA)] object-cover dark:border-[var(--border-primary)]" />;
  }
  return (
    <span aria-label={`${name} initials`} style={style}
      className="grid shrink-0 place-items-center rounded-full border-[1.5px] border-[var(--apex-line,#C9D6EA)] bg-[var(--apex-wash,#F0F7FF)] font-bold text-[var(--apex-ink,#0A1B42)] dark:border-[var(--border-primary)] dark:bg-[var(--accent-subtle)] dark:text-[var(--text-primary)]">
      {initialsOf(name, 'D')}
    </span>
  );
}

/**
 * A person's uploaded photo (photoUrl), as on Users and Roles; their initials
 * when there is none or it fails to load. `avatar` on a user is a colour code,
 * not a picture, so it is never used as an image.
 */
export function PersonAvatar({ name, photoUrl, size = 32, inverse = false }: { name: string; photoUrl?: string | null; size?: number; inverse?: boolean }) {
  const [failed, setFailed] = useState(false);
  const style = { width: size, height: size, fontSize: Math.max(11, Math.round(size * 0.36)) };
  if (photoUrl && !failed) {
    return <img src={photoUrl} alt={`${name} profile photo`} onError={() => setFailed(true)} style={style} className="shrink-0 rounded-full object-cover" />;
  }
  return (
    <span aria-label={`${name} initials`} style={style}
      className={`${inverse ? '' : 'apex-user-initials '}grid shrink-0 place-items-center rounded-full border font-semibold ${inverse
        ? 'border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--surface-card)]'
        : 'border-[var(--border-primary)] bg-[var(--accent-subtle)] text-[var(--accent-text)]'}`}>
      {initialsOf(name)}
    </span>
  );
}

/** The one spinner, in the accent colour. */
export function Spinner({ height = 'h-60', label = 'Loading' }: { height?: string; label?: string }) {
  return (
    <div className={`flex items-center justify-center ${height}`} role="status" aria-label={label}>
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[var(--accent)] border-t-transparent" />
    </div>
  );
}

/** A centred state box: icon badge, title, optional text and action. */
export function StateCard({ icon, title, body, action, as = 'h2' }: { icon: ReactNode; title: string; body?: ReactNode; action?: ReactNode; as?: 'h1' | 'h2' }) {
  const Title = as;
  return (
    <div className="mx-auto grid max-w-xl justify-items-center gap-3 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-8 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-[var(--accent-subtle)] text-[var(--accent-text)]">{icon}</span>
      <Title className="text-[20px] font-bold leading-7 text-[var(--text-primary)]">{title}</Title>
      {body && <p className="text-[14px] text-[var(--text-secondary)]">{body}</p>}
      {action}
    </div>
  );
}

/** No access, with Back to Home. The "Use Team…" hint only for people who have My Team. */
export function NoAccessCard({ title, roleName }: { title: string; roleName: string }) {
  const hasMyTeam = ['TEAM_LEAD', 'MANAGER', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  return (
    <StateCard
      as="h1"
      icon={<ShieldAlert size={24} />}
      title={title}
      body={hasMyTeam ? 'Use Team for your role-specific department and roster view.' : undefined}
      action={<BackButton to="Home" href="/dashboard" />}
    />
  );
}

/** A server or request error inside a pop-up, in a red box. */
export function PopupError({ children }: { children: ReactNode }) {
  return (
    <p role="alert" className="rounded-[12px] border border-[#F8DCDC] bg-[#FEF6F6] p-3 text-[14px] font-medium text-[#B91C1C] dark:border-[rgba(252,165,165,0.35)] dark:bg-[rgba(185,28,28,0.12)] dark:text-[#FCA5A5]">
      {children}
    </p>
  );
}

const errorText = (err: any, fallback: string) => {
  const message = err?.response?.data?.message ?? err?.message ?? err?.error;
  return (Array.isArray(message) ? message.join(' ') : message) || fallback;
};
export { errorText };

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const PHOTO_MAX = 5 * 1024 * 1024;

// ── New department / Edit department ────────────────────────────────────────

export function DepartmentFormDialog({ department, onClose }: { department?: any; onClose: () => void }) {
  const qc = useQueryClient();
  const editing = Boolean(department);
  const [name, setName] = useState<string>(department?.name ?? '');
  const [description, setDescription] = useState<string>(department?.description ?? '');
  const [file, setFile] = useState<File | null>(null);
  const [removePhoto, setRemovePhoto] = useState(false);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!file) { setPreview(null); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const currentPhoto = removePhoto ? null : (preview ?? department?.photoUrl ?? null);

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), description: description.trim() };
      let id: string = department?.id;
      if (editing) await departmentsApi.patch(id, body);
      else id = ((await departmentsApi.create(body)) as any)?.id;
      if (id && file) await departmentsApi.uploadPhoto(id, file);
      else if (id && editing && removePhoto && department?.photoUrl) await departmentsApi.removePhoto(id);
      return id;
    },
    onSuccess: (id) => {
      toast.success(editing ? 'Department updated' : 'Department created');
      qc.invalidateQueries({ queryKey: ['departments'] });
      if (id) qc.invalidateQueries({ queryKey: ['department', id] });
      onClose();
    },
    onError: (err: any) => {
      // A new department may exist even if its photo failed; refresh the list either way.
      qc.invalidateQueries({ queryKey: ['departments'] });
      setError(errorText(err, editing ? 'Failed to update department' : 'Failed to create department'));
    },
  });

  const pick = (picked?: File | null) => {
    if (!picked) return;
    if (!PHOTO_TYPES.includes(picked.type)) { setError('Choose a JPG, PNG or WebP image.'); return; }
    if (picked.size > PHOTO_MAX) { setError('The photo must be 5 MB or smaller.'); return; }
    setError('');
    setRemovePhoto(false);
    setFile(picked);
  };

  const busy = save.isPending;
  return (
    <PeoplePopup
      title={editing ? 'Edit department' : 'New department'}
      icon={editing ? <Pencil size={18} /> : <Building2 size={18} />}
      onClose={onClose}
      busy={busy}
      width={520}
      dismissPolicy="data-entry"
      footer={<>
        <button type="button" className={peopleBtn.outline} onClick={onClose} disabled={busy}>Cancel</button>
        <button type="button" className={peopleBtn.primary} disabled={busy || !name.trim()} onClick={() => { setError(''); save.mutate(); }}>
          <Check size={16} /> {busy ? (editing ? 'Saving...' : 'Creating...') : (editing ? 'Save' : 'Create')}
        </button>
      </>}
    >
      <label className="block">
        <span className="apex-label">Name *</span>
        <input type="text" value={name} onChange={(e) => setName(e.target.value)} className="apex-input" placeholder="e.g., Finance" autoFocus />
      </label>
      <label className="block">
        <span className="apex-label">Description</span>
        <input type="text" value={description} onChange={(e) => setDescription(e.target.value)} className="apex-input" placeholder="Brief description" />
      </label>
      <div>
        <span className="apex-label">Profile photo</span>
        <div className="flex items-center gap-3">
          <DepartmentPhoto name={name.trim() || 'Department'} photoUrl={currentPhoto} size={80} />
          <div className="flex flex-col items-start gap-1.5">
            <div className="flex flex-wrap gap-2">
              <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} onClick={() => inputRef.current?.click()} disabled={busy}>
                <Upload size={14} /> {currentPhoto ? 'Change photo' : 'Upload photo'}
              </button>
              {currentPhoto && (
                <button type="button" className={`${peopleBtn.outline} ${peopleBtn.small}`} disabled={busy}
                  onClick={() => { setFile(null); setRemovePhoto(Boolean(department?.photoUrl)); }}>
                  <X size={14} /> Remove photo
                </button>
              )}
            </div>
            <span className="text-[12px] text-[var(--text-secondary)]">JPG, PNG or WebP · without a photo the initials show</span>
          </div>
          <input ref={inputRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
            onChange={(e) => { pick(e.target.files?.[0]); e.target.value = ''; }} />
        </div>
      </div>
      {error && <PopupError>{error}</PopupError>}
    </PeoplePopup>
  );
}

// ── Delete department ───────────────────────────────────────────────────────

export function DeleteDepartmentDialog({ department, onClose, onDeleted }: { department: { id: string; name: string }; onClose: () => void; onDeleted?: () => void }) {
  const qc = useQueryClient();
  const [error, setError] = useState('');
  const remove = useMutation({
    mutationFn: () => departmentsApi.remove(department.id),
    onSuccess: () => {
      toast.success('Department deleted');
      qc.invalidateQueries({ queryKey: ['departments'] });
      onClose();
      onDeleted?.();
    },
    onError: (err: any) => setError(errorText(err, 'Cannot delete department')),
  });
  const busy = remove.isPending;
  return (
    <PeoplePopup
      title="Delete department?"
      icon={<Trash2 size={18} />}
      onClose={onClose}
      busy={busy}
      width={460}
      dismissPolicy="confirmation"
      footer={<>
        <button type="button" className={peopleBtn.outline} onClick={onClose} disabled={busy}>{error ? 'Close' : 'Cancel'}</button>
        <button type="button" className={peopleBtn.danger} onClick={() => remove.mutate()} disabled={busy || Boolean(error)}>
          <Trash2 size={16} /> {busy ? 'Deleting...' : 'Delete'}
        </button>
      </>}
    >
      {error ? <PopupError>{error}</PopupError> : (
        <>
          <p className="text-[14px] text-[var(--text-primary)]">Delete <b>{department.name}</b>? This cannot be undone.</p>
          <p className="text-[14px] text-[var(--text-secondary)]">A department can be deleted only when it has no active members, teams, tickets or projects.</p>
        </>
      )}
    </PeoplePopup>
  );
}
