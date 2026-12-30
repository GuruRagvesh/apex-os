'use client';

import { useState, useEffect, type ReactNode } from 'react';
import NextImage from 'next/image';
import { useSearchParams } from 'next/navigation';
import { SHOW_SWITCH_CONTROLS_IN_SETTINGS } from './settings-switches';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@apex/core-identity';
import { settingsApi, taskTypesApi } from '@/lib/api';
import { authApi } from '@apex/core-identity/api';
import { usersApi } from '@apex/core-users/api';
import { departmentsApi } from '@apex/core-organization-departments/api';
import { UserAvatar, avatarBackground, isDefaultAvatarColor } from '@apex/shared-ui/components/user-avatar';
import toast from 'react-hot-toast';
import {
  User, Shield, Palette, Building2,
  Eye, EyeOff, Lock, Tags, Bell, UsersRound, Clock3,
  ExternalLink, Globe2, IndianRupee, Mail, MapPin,
  Network,
  BookOpenCheck, PencilLine, Check, Activity, ChevronDown, ChevronUp, Trash2, Plus, ToggleRight,
  CalendarCheck,
} from 'lucide-react';
import { cn } from '@apex/shared-utilities';
import { useTheme, type ThemeId, type ThemeChoice, type AccentId } from '@apex/shared-utilities/use-theme';
import { ACCENT_PICKER_ENABLED, DEFAULT_ACCENT, applyAppearanceForUser, readAppearancePreference, resolveTheme, THEME_CHOICE_KEY, writeAppearancePreference } from '@apex/shared-utilities/appearance-preferences';
import { enablePushNotifications, supportsPushNotifications } from '@/lib/push-notifications';
import { TeamLeadershipSection } from './TeamLeadershipSection';
import { AvailabilityControl } from '@/components/profile/AvailabilityControl';
import { OrganizationHierarchySection } from './OrganizationHierarchySection';
import { ComplianceSettings } from '@/components/transitions/ComplianceSettings';
import { WidgetAppearanceSetting } from '@/components/workday/widget/WidgetAppearanceSetting';
import { AttendanceRulesSettings } from '@/components/settings/AttendanceRulesSettings';
import { FeatureSwitchesSettings } from '@/components/hr-management/FeatureSwitchesSettings';
import { BreakSoundPicker, DEFAULT_BREAK_SOUND, isBreakSoundId } from '@/components/notifications/BreakSoundPicker';
import { MyPoliciesSection } from './MyPoliciesSection';
import { PolicyAdministrationSection } from './PolicyAdministrationSection';
import { InfoTip, SettingsBox, Segmented, UnsavedPopup, btnPrimary, btnOutline, btnDanger, btnSmall, btnText } from './settings-ui';
import { BackButton, Select, useConfirmDialog } from '@apex/shared-ui';
import { ActivityLogScreen } from '@apex/system-audit';
import { ProfileNotes } from '@/components/profile/ProfileNotes';
import { showsSalesCrmWorkspace, useSalesCrmAccess } from '@apex/sales-crm-shared/api';

// ── Shared CSS-variable-aware styles ──────────────────────────────────────────
const inputCls  = 'apex-input';
const labelCls  = 'apex-label';
const cardCls   = 'apex-card p-6 space-y-4';

// DESIGN.md colours (owner, 2026-11-26); a colour picked earlier still shows as it was.
const AVATAR_COLORS = ['#18468B', '#2E7FC4', '#0D8A62', '#C45C0A', '#B54848', '#646C7C'];
const AVATAR_COLOR_NAMES: Record<string, string> = { '#18468B': 'Blue', '#2E7FC4': 'Sky', '#0D8A62': 'Green', '#C45C0A': 'Orange', '#B54848': 'Red', '#646C7C': 'Grey' };

// ── Toggle ────────────────────────────────────────────────────────────────────
function Toggle({ checked, onChange, disabled = false, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      role="switch"
      aria-label={label}
      aria-checked={checked}
      disabled={disabled}
      className="relative w-10 h-6 rounded-full transition-colors flex-shrink-0 disabled:opacity-50"
      style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--bg-tertiary)' }}
    >
      <span className={cn('absolute top-1 w-4 h-4 bg-white rounded-full shadow transition-all', checked ? 'left-5' : 'left-1')} />
    </button>
  );
}

function ToggleRow({ label, desc, checked, onChange }: {
  label: string; desc: string; checked: boolean; onChange: (v: boolean) => void;
}) {
  return (
    <div
      className="flex items-center justify-between py-3 border-b last:border-0"
      style={{ borderColor: 'var(--border-subtle)' }}
    >
      <div className="mr-4 flex min-w-0 items-center gap-1.5">
        <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{label}</p>
        {desc && <InfoTip text={desc} />}
      </div>
      <Toggle checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

function SaveBtn({ loading, label = 'Save changes' }: { loading: boolean; label?: string }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className={btnPrimary}
    >
      {loading ? 'Saving…' : label}
    </button>
  );
}

function ReferenceHeading({ title, description }: { title: string; description: string }) {
  return <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
    <div>
      <h2 className="text-lg font-semibold" style={{ color: 'var(--text-primary)' }}>{title}</h2>
      <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>{description}</p>
    </div>
    <span className="w-fit rounded-full border px-3 py-1 text-xs font-medium" style={{ borderColor: 'var(--accent-border)', backgroundColor: 'var(--accent-subtle)', color: 'var(--accent-text)' }}>Reference only</span>
  </div>;
}

function ReferenceValue({ label, value, hint }: { label: string; value: React.ReactNode; hint?: string }) {
  return <div className="rounded-xl border p-4" style={{ borderColor: 'var(--border-subtle)', backgroundColor: 'var(--bg-secondary)' }}>
    <p className="text-xs font-medium uppercase tracking-wide" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
    <p className="mt-1 text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>{value}</p>
    {hint && <p className="mt-1 text-xs" style={{ color: 'var(--text-secondary)' }}>{hint}</p>}
  </div>;
}

function ProfileFact({ label, value, muted = false, pre = false }: { label: string; value: React.ReactNode; muted?: boolean; pre?: boolean }) {
  return <div className="min-w-0">
    <p className="text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>{label}</p>
    <div className={cn('mt-1 break-words text-[14px]', pre && 'whitespace-pre-wrap')} style={{ color: muted ? 'var(--text-tertiary)' : 'var(--text-primary)' }}>{value}</div>
  </div>;
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Profile
// ─────────────────────────────────────────────────────────────────────────────
/** `aside`: drawn beside the details box (Notes, owner 10 Dec 2026). */
function ProfileSection({ user, aside }: { user: any; aside?: ReactNode }) {
  const [name, setName]   = useState(user?.name ?? '');
  const [bio, setBio]     = useState(user?.bio ?? '');
  const [color, setColor] = useState(user?.avatar ?? AVATAR_COLORS[0]);
  const [saving, setSaving] = useState(false);
  const [photoSaving, setPhotoSaving] = useState(false);
  const [crop, setCrop] = useState<{ file: File; url: string } | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const updateUser = useAuthStore((s) => s.updateUser);
  // One box (owner, 2026-11-26): view mode by default, Edit profile turns it into the form.
  const [editing, setEditing] = useState(false);
  const { confirm, dialog } = useConfirmDialog();

  const roleName = (user?.role as any)?.name ?? user?.role ?? '';
  const roleLabel = String(roleName).replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter: string) => letter.toUpperCase());
  const deptName = (user?.department as any)?.name ?? '';
  const title = typeof user?.designation === 'string' && user.designation.trim()
    ? user.designation.trim() : roleName.replaceAll('_', ' ').toLowerCase().replace(/\b\w/g, (letter: string) => letter.toUpperCase());

  useEffect(() => {
    setName(user?.name ?? '');
    setBio(user?.bio ?? '');
    setColor(user?.avatar ?? AVATAR_COLORS[0]);
  }, [user?.id, user?.name, user?.bio, user?.avatar]);

  useEffect(() => () => { if (crop) URL.revokeObjectURL(crop.url); }, [crop]);

  useEffect(() => {
    if (!crop) return;
    const onEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setCrop(null); };
    document.addEventListener('keydown', onEscape);
    return () => document.removeEventListener('keydown', onEscape);
  }, [crop]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await usersApi.updateMe({ name: name.trim(), avatar: color, bio });
      updateUser({ name: name.trim(), avatar: color, bio });
      useAuthStore.setState((s: any) => ({ user: { ...s.user, avatar: color, bio } }));
      toast.success('Profile updated');
      setEditing(false);
    } catch (err: any) {
      toast.error(err?.message ?? 'Failed to save profile');
    } finally {
      setSaving(false);
    }
  };

  const handlePhotoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png'].includes(file.type)) { toast.error('Use a JPG or PNG photo'); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error('Max 2MB'); return; }
    setCrop({ file, url: URL.createObjectURL(file) });
    setCropZoom(1); setCropX(50); setCropY(50);
    e.target.value = '';
  };

  const saveCroppedPhoto = async () => {
    if (!crop) return;
    setPhotoSaving(true);
    try {
      const image = new Image();
      image.src = crop.url;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = 512; canvas.height = 512;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Image editor unavailable');
      const baseScale = Math.max(512 / image.naturalWidth, 512 / image.naturalHeight);
      const baseWidth = image.naturalWidth * baseScale;
      const baseHeight = image.naturalHeight * baseScale;
      // object-position followed by a centered CSS zoom, matching the preview.
      const width = baseWidth * cropZoom;
      const height = baseHeight * cropZoom;
      const left = 256 + ((512 - baseWidth) * cropX / 100 - 256) * cropZoom;
      const top = 256 + ((512 - baseHeight) * cropY / 100 - 256) * cropZoom;
      context.drawImage(image, left, top, width, height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, crop.file.type, 0.9));
      if (!blob) throw new Error('Could not prepare photo');
      const file = new File([blob], crop.file.name, { type: crop.file.type });
      const data = await usersApi.uploadPhoto(file) as any;
      useAuthStore.setState((s: any) => ({ user: { ...s.user, photoUrl: data.photoUrl } }));
      setCrop(null);
      toast.success('Photo updated!');
    } catch { toast.error('Failed to upload photo'); }
    finally { setPhotoSaving(false); }
  };

  const handleRemovePhoto = async () => {
    // Asks first (owner, 2026-11-26) — removing the photo cannot be undone.
    if (!(await confirm({ title: 'Remove your photo?', message: 'Your initials will show instead until you add a new photo.', confirmLabel: 'Remove photo' }))) return;
    try {
      await (usersApi as any).removePhoto();
      useAuthStore.setState((s: any) => ({ user: { ...s.user, photoUrl: null } }));
      toast.success('Photo removed');
    } catch { toast.error('Failed to remove photo'); }
  };

  return (
    <form onSubmit={handleSave}>
      {dialog}
      {/* Layout (owner, 10 Dec 2026): the header strip on its own; under it the details box
          (one fact a line) on the left and Notes on the right. */}
      <section aria-label="Your profile" className="overflow-visible rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)]">
        {/* Header row, like Organization › Profile: photo or initials, name, title · department, actions. */}
        <div className="flex flex-wrap items-center gap-4 p-5">
          <UserAvatar name={name} avatar={color} photoUrl={user?.photoUrl} size="lg" className="!h-12 !w-12" />
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>
              Your profile<InfoTip text="Introduce yourself to your team and manage how you appear across APEX OS." align="left" />
            </p>
            <h2 className="break-words text-[20px] font-bold leading-7" style={{ color: 'var(--text-primary)' }}>{name.trim() || 'Your name'}</h2>
            <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>{title || 'Team member'}{deptName ? ` · ${deptName}` : ''}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editing ? <>
              <label className={cn(btnOutline, btnSmall, 'cursor-pointer', photoSaving && 'pointer-events-none opacity-50')}>
                <input type="file" accept="image/jpeg,image/png" className="sr-only" onChange={handlePhotoUpload} disabled={photoSaving} aria-label="Upload profile photo" />
                {photoSaving ? 'Uploading…' : 'Change photo'}
              </label>
              {user?.photoUrl && <button type="button" onClick={handleRemovePhoto} className={cn(btnDanger, btnSmall)}>Remove photo</button>}
              <InfoTip text="JPG or PNG, up to 2 MB. Your photo appears throughout APEX OS." align="right" />
            </> : <>
              <AvailabilityControl align="right" />
              <button type="button" onClick={() => setEditing(true)} className={cn(btnPrimary, btnSmall)}><PencilLine size={16} aria-hidden="true" />Edit profile</button>
            </>}
          </div>
        </div>
      </section>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-2">
      <section aria-label="Profile details" className="min-w-0 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)]">
        {editing ? (
          <div className="space-y-4 p-5">
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label htmlFor="profile-display-name" className={cn(labelCls, 'flex items-center gap-1.5')}>Display name<InfoTip text="This is the name teammates see on tickets and messages." /></label>
                <input id="profile-display-name" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} maxLength={100} required autoComplete="name" />
              </div>
              <div>
                <p className={labelCls}>Fallback avatar colour</p>
                <div className="flex h-10 flex-wrap items-center gap-2" role="group" aria-label="Fallback avatar colour">
                  {AVATAR_COLORS.map((c) => <button key={c} type="button" onClick={() => setColor(c)} aria-label={`Use ${AVATAR_COLOR_NAMES[c] ?? c} as avatar colour`} aria-pressed={color === c}
                    className="h-7 w-7 rounded-full transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                    style={{ background: c, boxShadow: color === c ? `0 0 0 2px var(--surface-card), 0 0 0 4px ${c}` : undefined }} />)}
                </div>
              </div>
            </div>
            <div>
              <label htmlFor="profile-bio" className={labelCls}>About me <span className="font-normal" style={{ color: 'var(--text-tertiary)' }}>({bio.length}/200)</span></label>
              <textarea id="profile-bio" value={bio} onChange={(e) => setBio(e.target.value)} maxLength={200}
                className={`${inputCls} resize-none`} rows={4} placeholder="What do you work on? What should teammates know?" />
            </div>
            <div className="grid gap-4 md:grid-cols-2">
              <ProfileFact label="Work email" value={user?.email ?? '—'} />
              <ProfileFact label="Role · Department" value={`${roleLabel || '—'}${deptName ? ` · ${deptName}` : ''}`} />
            </div>
            <div className="rounded-[14px] p-3 text-[12px]" style={{ backgroundColor: 'var(--bg-secondary)', color: 'var(--text-secondary)' }}>
              Your role, department and work email are managed by the organization. Official personal information is handled separately with HR approval.
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <button type="button" className={btnOutline} disabled={saving} onClick={() => {
                setName(user?.name ?? ''); setBio(user?.bio ?? ''); setColor(user?.avatar ?? AVATAR_COLORS[0]); setEditing(false);
              }}>Cancel</button>
              <SaveBtn loading={saving} label="Save profile" />
            </div>
          </div>
        ) : (
          <div className="grid gap-y-4 p-5">
            <ProfileFact label="About" value={bio.trim() || 'Add a short introduction so teammates know what you work on.'} muted={!bio.trim()} pre />
            <ProfileFact label="Display name" value={name.trim() || '—'} />
            <ProfileFact label="Role" value={roleLabel || '—'} />
            <ProfileFact label="Work email" value={user?.email ?? '—'} />
            <ProfileFact label="Fallback avatar colour" value={<span className="inline-flex items-center gap-2"><span className="h-5 w-5 rounded-full" style={{ background: avatarBackground(color) }} />{isDefaultAvatarColor(color)
              // Not picked yet: the theme's own colour (green theme → green, blue → stays as it was).
              ? <><span className="apex-only-green">Green</span><span className="apex-only-blue">{color}</span></>
              : (AVATAR_COLOR_NAMES[color] ?? color)}</span>} />
            <ProfileFact label="Department" value={deptName || '—'} />
          </div>
        )}
      </section>
      {aside && <div className="min-w-0">{aside}</div>}
      </div>
      {crop && <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-4" role="presentation">
        <div role="dialog" aria-modal="true" aria-labelledby="photo-crop-title" className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl" style={{ backgroundColor: 'var(--surface-elevated)', borderColor: 'var(--border-primary)', color: 'var(--text-primary)' }}>
          <h3 id="photo-crop-title" className="text-lg font-semibold">Adjust your photo</h3>
          <p className="mb-4 mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Move and zoom the photo to choose what teammates see.</p>
          <div className="mx-auto h-48 w-48 overflow-hidden rounded-full border-4" style={{ borderColor: 'var(--border-primary)' }}>
            <img src={crop.url} alt="Profile photo crop preview" className="h-full w-full object-cover" style={{ objectPosition: `${cropX}% ${cropY}%`, transform: `scale(${cropZoom})` }} />
          </div>
          <div className="mt-5 space-y-3">
            <label className="block text-xs">Zoom<input type="range" min="1" max="2.5" step="0.05" value={cropZoom} onChange={(event) => setCropZoom(Number(event.target.value))} className="mt-1 w-full" /></label>
            <label className="block text-xs">Horizontal position<input type="range" min="0" max="100" value={cropX} onChange={(event) => setCropX(Number(event.target.value))} className="mt-1 w-full" /></label>
            <label className="block text-xs">Vertical position<input type="range" min="0" max="100" value={cropY} onChange={(event) => setCropY(Number(event.target.value))} className="mt-1 w-full" /></label>
          </div>
          <div className="mt-5 flex justify-end gap-2">
            <button type="button" disabled={photoSaving} onClick={() => setCrop(null)} className={btnOutline}>Cancel</button>
            <button type="button" disabled={photoSaving} onClick={saveCroppedPhoto} className={btnPrimary}>{photoSaving ? 'Saving…' : 'Save photo'}</button>
          </div>
        </div>
      </div>}
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Security
// ─────────────────────────────────────────────────────────────────────────────
function SecuritySection({ user }: { user: any }) {
  const [cur, setCur]   = useState('');
  const [newP, setNewP] = useState('');
  const [conf, setConf] = useState('');
  const [show, setShow] = useState({ cur: false, new: false, con: false });
  const [saving, setSaving] = useState(false);

  const strength = newP.length === 0 ? 0 : newP.length < 8 ? 1 : newP.length < 12 || !/[^a-zA-Z0-9]/.test(newP) ? 2 : 3;
  const strengthLabel = ['', 'Weak', 'Medium', 'Strong'];
  const strengthColor = ['', 'bg-[#B91C1C]', 'bg-[#E6C35C]', 'bg-[#0D8A62]'];
  const strengthText  = ['', 'text-[#B91C1C]', 'text-[#977428]', 'text-[#0D8A62]'];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newP !== conf)   return toast.error('Passwords do not match');
    if (newP.length < 8) return toast.error('Password must be at least 8 characters');
    setSaving(true);
    try {
      await authApi.changePassword(cur, newP);
      toast.success('Password changed successfully!');
      setCur(''); setNewP(''); setConf('');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to change password');
    } finally { setSaving(false); }
  };

  const fields = [
    { label: 'Current password', val: cur, set: setCur, key: 'cur' as const },
    { label: 'New password',     val: newP, set: setNewP, key: 'new' as const },
    { label: 'Confirm password', val: conf, set: setConf, key: 'con' as const },
  ];

  return (
    <form onSubmit={handleSubmit} className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
      <SettingsBox title="Change password"><div className="space-y-4">
        {fields.map(({ label, val, set, key }) => (
          <div key={key}>
            <label className={labelCls}>{label}</label>
            <div className="relative">
              <input type={show[key] ? 'text' : 'password'} value={val} onChange={(e) => set(e.target.value)}
                className={`${inputCls} pr-10`} required autoComplete={key === 'cur' ? 'current-password' : 'new-password'} />
              <button type="button" onClick={() => setShow((s) => ({ ...s, [key]: !s[key] }))}
                aria-label={`${show[key] ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
                className="absolute right-3 top-1/2 -translate-y-1/2 transition-colors"
                style={{ color: 'var(--text-tertiary)' }}
                onMouseEnter={(e) => (e.currentTarget.style.color = 'var(--text-secondary)')}
                onMouseLeave={(e) => (e.currentTarget.style.color = 'var(--text-tertiary)')}
              >
                {show[key] ? <EyeOff size={14} /> : <Eye size={14} />}
              </button>
            </div>
          </div>
        ))}

        {newP.length > 0 && (
          <div className="space-y-1">
            <div className="flex gap-1">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className={cn('h-1.5 flex-1 rounded-full transition-all', i <= strength ? strengthColor[strength] : '')}
                  style={i > strength ? { backgroundColor: 'var(--bg-tertiary)' } : undefined}
                />
              ))}
            </div>
            <p className={cn('text-xs font-medium', strengthText[strength])}>{strengthLabel[strength]}</p>
          </div>
        )}
        <div className="flex justify-end"><SaveBtn loading={saving} label="Change password" /></div>
      </div></SettingsBox>

      <SettingsBox title="Session">
        <div className="space-y-3 text-sm">
          <div
            className="flex items-center justify-between py-2 border-b"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <span style={{ color: 'var(--text-tertiary)' }}>Last sign in</span>
            <span className="font-medium" style={{ color: 'var(--text-secondary)' }}>
              {user?.lastLoginAt
                ? new Date(user.lastLoginAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
                : 'Unavailable'}
            </span>
          </div>
          <div className="flex items-center justify-between py-2">
            <span style={{ color: 'var(--text-tertiary)' }}>Account status</span>
            <span className={cn('text-xs px-2.5 py-1 rounded-full font-semibold border', user?.isActive ? 'border-[#CDEBD8] bg-[rgba(108,192,139,.12)] text-[#2E7D4F]' : 'border-[#F3C9C9] bg-[#FDF1F1] text-[#B91C1C]')}>
              {user?.isActive ? 'Active' : 'Inactive'}
            </span>
          </div>
          <div className="flex items-center justify-between border-t py-2" style={{ borderColor: 'var(--border-subtle)' }}>
            <span style={{ color: 'var(--text-tertiary)' }}>Current session</span>
            <span style={{ color: 'var(--text-secondary)' }}>Active in this browser</span>
          </div>
        </div>
      </SettingsBox>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Notifications
// ─────────────────────────────────────────────────────────────────────────────
const NOTIF_DEFAULTS = {
  assignedTicket: true,
  statusChanged:  true,
  commentAdded:   false,
  ticketResolved: true,
  ticketBlocked:  true,
  reviewPending:  true,
  projectCreated: true,
  breakOverrun:   true,
  workdayStart:   true,
  workdayEnd:     true,
  leaveApproved:  true,
  leaveRejected:  true,
  teamLeaveApply: true,
  attendanceCorrection: true,
  attendanceCorrectionDecided: true,
  inApp:          true,
  pushEnabled:    true,
  quietHoursEnabled: true,
  quietFrom:      '22:00',
  quietTo:        '08:00',
  breakWarningSound: DEFAULT_BREAK_SOUND,
};

// Per-event channels (spec §4, §11.4). Notification Center always keeps every
// notification; these switches only decide popups and push. There is no email
// delivery path for these events yet, so no email switch is shown.
type ChannelKey = 'popup' | 'push';
const NOTIF_EVENTS: { group: 'Tickets' | 'Leave' | 'Workday & attendance' | 'Projects'; key: keyof typeof NOTIF_DEFAULTS; label: string; desc: string; managerOnly?: boolean }[] = [
  { group: 'Tickets', key: 'assignedTicket', label: 'Assigned to me', desc: 'A ticket is assigned to you' },
  { group: 'Tickets', key: 'statusChanged', label: 'Status changed', desc: 'A ticket you follow changes status' },
  { group: 'Tickets', key: 'commentAdded', label: 'New comment', desc: 'Someone comments on your ticket' },
  { group: 'Tickets', key: 'ticketResolved', label: 'Ticket resolved', desc: 'A ticket you raised is resolved' },
  { group: 'Tickets', key: 'ticketBlocked', label: 'Ticket blocked', desc: 'A ticket needs attention because it is blocked' },
  { group: 'Tickets', key: 'reviewPending', label: 'Review needed', desc: 'Work is waiting for your review' },
  { group: 'Leave', key: 'leaveApproved', label: 'Leave approved', desc: 'Your leave request is approved' },
  { group: 'Leave', key: 'leaveRejected', label: 'Leave rejected', desc: 'Your leave request is rejected' },
  { group: 'Leave', key: 'teamLeaveApply', label: 'Team leave request', desc: 'A team member applies for leave', managerOnly: true },
  { group: 'Workday & attendance', key: 'workdayStart', label: 'Start reminder', desc: 'Your workday is due to begin' },
  { group: 'Workday & attendance', key: 'workdayEnd', label: 'End reminder', desc: 'Your workday is due to end' },
  { group: 'Workday & attendance', key: 'breakOverrun', label: 'Break overrun', desc: 'A break exceeds its scheduled length' },
  { group: 'Workday & attendance', key: 'attendanceCorrection', label: 'Attendance correction', desc: 'A correction needs attention' },
  { group: 'Workday & attendance', key: 'attendanceCorrectionDecided', label: 'Correction decision', desc: 'Your attendance correction is decided' },
  { group: 'Projects', key: 'projectCreated', label: 'New project', desc: 'A project is created for your team' },
];

// Sales CRM (owner, 18 Dec 2026). Keys are the server's `salesCrm.<event>` preference keys; the bell keeps every row and
// these switches decide the popup. Sales CRM push is switched on for the whole company on the server (SALES_CRM_PUSH_ENABLED),
// and the daily overdue summary is never a popup or push, so neither has a switch here.
const SALES_CRM_NOTIF_EVENTS: { key: string; label: string; desc: string }[] = [
  { key: 'salesCrm.lead.created', label: 'Lead created', desc: 'A new lead is added for you or your team' },
  { key: 'salesCrm.lead.stage_changed', label: 'Stage change', desc: 'A lead moves to another stage, with the next follow-up' },
  { key: 'salesCrm.followup.created', label: 'Follow-up added', desc: 'A follow-up is scheduled on your lead' },
  { key: 'salesCrm.followup.completed', label: 'Follow-up done', desc: 'A follow-up on your lead is marked done' },
  { key: 'salesCrm.requirement.received', label: 'Requirement received', desc: 'A requirement is captured at Level 3(A), 4(A) or 6' },
  { key: 'salesCrm.lead.owner_changed', label: 'Owner change', desc: 'A lead is assigned to you or moved from you' },
  { key: 'salesCrm.lead.updated', label: 'Information added', desc: 'Someone edits your lead or adds a note' },
];

function ChannelSwitch({ checked, onChange, label, disabled = false }: { checked: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      disabled={disabled}
      className="relative inline-flex h-5 w-9 flex-shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-40"
      style={{ backgroundColor: checked ? 'var(--accent)' : 'var(--bg-tertiary)' }}
    >
      <span className="inline-block h-4 w-4 rounded-full bg-white shadow transition-transform" style={{ transform: checked ? 'translateX(18px)' : 'translateX(2px)' }} />
    </button>
  );
}

function notificationCacheKey(userId: string | null | undefined): string | null {
  return userId ? `apexNotifPrefs:${userId}` : null;
}

function readCachedNotificationPreferences(userId: string | null | undefined): Record<string, any> {
  const key = notificationCacheKey(userId);
  if (typeof window === 'undefined' || !key) return {};
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}');
    return value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  } catch {
    return {};
  }
}

// Preferences are shared by several Settings screens. Keep this screen's
// payload limited to notification keys so an older tab cannot overwrite a
// newer Team operations (or other) save.
function notificationPreferencesOnly(value: unknown): Partial<typeof NOTIF_DEFAULTS> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const source = value as Record<string, unknown>;
  return Object.fromEntries(
    (Object.keys(NOTIF_DEFAULTS) as Array<keyof typeof NOTIF_DEFAULTS>)
      .filter((key) => typeof source[key] === typeof NOTIF_DEFAULTS[key])
      .map((key) => [key, source[key]]),
  ) as Partial<typeof NOTIF_DEFAULTS>;
}

function NotificationsSection({ isManager }: { isManager: boolean }) {
  const userId = useAuthStore((state) => state.user?.id);
  const salesCrmAccess = useSalesCrmAccess();
  const showSalesCrm = showsSalesCrmWorkspace(salesCrmAccess, userId);
  const [prefs, setPrefs] = useState(NOTIF_DEFAULTS);
  const [channels, setChannels] = useState<Record<string, Partial<Record<ChannelKey | 'email', boolean>>>>({});
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [loadState, setLoadState] = useState<'loading' | 'server' | 'offline'>('loading');
  const [notificationTimezone, setNotificationTimezone] = useState('Asia/Kolkata');
  const [deviceStatus, setDeviceStatus] = useState<'checking' | 'enabled' | 'not-enabled' | 'blocked' | 'unsupported'>('checking');
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({ Tickets: true, Leave: true });
  const [saving, setSaving] = useState(false);
  const [enablingDevice, setEnablingDevice] = useState(false);

  // Hydrate from server prefs (falling back to localStorage) after mount
  useEffect(() => {
    if (!userId) return;
    let current = true;
    setLoadState('loading');
    usersApi.getPreferences()
      .then((remote: any) => {
        if (!current) return;
        const local = readCachedNotificationPreferences(userId);
        // Server wins over localStorage for cross-device sync; local is the cache
        const merged = { ...NOTIF_DEFAULTS, ...notificationPreferencesOnly(local), ...notificationPreferencesOnly(remote) };
        const savedChannels = remote?.channels ?? local.channels;
        const nextChannels = savedChannels && typeof savedChannels === 'object' && !Array.isArray(savedChannels) ? savedChannels : {};
        setPrefs(merged);
        setChannels(nextChannels);
        setSavedSnapshot(JSON.stringify({ prefs: merged, channels: nextChannels }));
        setNotificationTimezone(typeof remote?.timezone === 'string' ? remote.timezone : 'Asia/Kolkata');
        setLoadState('server');
      })
      .catch(() => {
        if (!current) return;
        // Offline fallback: use localStorage only
        const local = readCachedNotificationPreferences(userId);
        const nextPrefs = { ...NOTIF_DEFAULTS, ...notificationPreferencesOnly(local) };
        const nextChannels = local.channels && typeof local.channels === 'object' && !Array.isArray(local.channels) ? local.channels : {};
        setPrefs(nextPrefs);
        setChannels(nextChannels);
        setSavedSnapshot(JSON.stringify({ prefs: nextPrefs, channels: nextChannels }));
        setNotificationTimezone(typeof local.timezone === 'string' ? local.timezone : 'Asia/Kolkata');
        setLoadState('offline');
      });
    return () => { current = false; };
  }, [userId]);

  useEffect(() => {
    if (!supportsPushNotifications()) { setDeviceStatus('unsupported'); return; }
    if (Notification.permission === 'denied') { setDeviceStatus('blocked'); return; }
    let current = true;
    void navigator.serviceWorker.getRegistration('/').then(async (registration) => {
      const subscription = await registration?.pushManager.getSubscription();
      if (current) setDeviceStatus(subscription ? 'enabled' : 'not-enabled');
    }).catch(() => { if (current) setDeviceStatus('not-enabled'); });
    return () => { current = false; };
  }, []);

  const dirty = loadState !== 'loading' && savedSnapshot !== JSON.stringify({ prefs, channels });

  const toggle = (k: keyof typeof prefs) => setPrefs((p) => ({ ...p, [k]: !p[k] }));

  // A legacy `false` for an event reads as every channel off; a per-channel
  // choice wins over it, channel by channel.
  const channelOn = (eventKey: string, c: ChannelKey) => {
    const own = channels[eventKey]?.[c];
    return typeof own === 'boolean' ? own : (prefs as any)[eventKey] !== false;
  };
  const toggleChannel = (eventKey: string, c: ChannelKey) =>
    setChannels((ch) => ({ ...ch, [eventKey]: { ...(ch[eventKey] ?? {}), [c]: !channelOn(eventKey, c) } }));
  // "Information added" covers lead edits and notes, which the server records under two event keys.
  const toggleSalesCrmPopup = (eventKey: string) => {
    const next = !channelOn(eventKey, 'popup');
    const keys = eventKey === 'salesCrm.lead.updated' ? [eventKey, 'salesCrm.lead.note_added'] : [eventKey];
    setChannels((ch) => ({ ...ch, ...Object.fromEntries(keys.map((key) => [key, { ...(ch[key] ?? {}), popup: next }])) }));
  };

  const handleSave = async () => {
    if (!userId || loadState === 'loading') return;
    setSaving(true);
    const body = { ...notificationPreferencesOnly(prefs), channels };
    try {
      await usersApi.updatePreferences(body);
      const key = notificationCacheKey(userId);
      if (key) localStorage.setItem(key, JSON.stringify(body));
      setSavedSnapshot(JSON.stringify({ prefs, channels }));
      setLoadState('server');
      toast.success('Notification preferences saved');
    } catch (err: any) {
      toast.error('Notification preferences were not saved. Please retry.');
    } finally {
      setSaving(false);
    }
  };

  const enableThisDevice = async () => {
    setEnablingDevice(true);
    try {
      const result = await enablePushNotifications();
      if (result === 'enabled') { setDeviceStatus('enabled'); toast.success('System notifications enabled on this device'); }
      else if (result === 'denied') { setDeviceStatus('blocked'); toast.error('Notifications are blocked in this browser'); }
      else if (result === 'unconfigured') toast.error('Server push is not configured yet');
      else toast.error('Push notifications are not supported on this device');
    } catch (error: any) {
      toast.error(error?.message ?? 'Could not enable system notifications');
    } finally {
      setEnablingDevice(false);
    }
  };

  if (loadState === 'loading') return <div className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 text-sm" role="status">Loading notification preferences…</div>;

  const saveButton = (small = false) => (
    <button type="button" onClick={handleSave} disabled={saving || !dirty}
      className={cn(btnPrimary, small && btnSmall)}>
      {saving ? 'Saving…' : 'Save changes'}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-1.5">
        <h2 className="text-[20px] font-bold leading-7" style={{ color: 'var(--text-primary)' }}>Notifications</h2>
        <InfoTip testId="notification-center-note" align="left" text="Choose which events interrupt you. The bell keeps the full notification history even when popup or push alerts are off." />
      </div>
      {loadState === 'offline' && <p className="text-xs" role="status" style={{ color: 'var(--color-warning)' }}>Server unavailable. Showing this account’s saved browser copy; changes cannot be saved until the connection returns.</p>}

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(360px,1fr)]">
        <div className="space-y-4">
          {(['Tickets', 'Leave', 'Workday & attendance', 'Projects'] as const).map((group) => (
            <div key={group} className="overflow-hidden rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)]" data-testid={`notif-matrix-${group.toLowerCase().replace(/[^a-z]+/g, '-')}`}>
              <button type="button" aria-expanded={!!expandedGroups[group]} onClick={() => setExpandedGroups((current) => ({ ...current, [group]: !current[group] }))}
                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px]">
                <span className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>{group}</span>
                <span className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>{NOTIF_EVENTS.filter((event) => event.group === group && (!event.managerOnly || isManager)).length} events {expandedGroups[group] ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}</span>
              </button>
              {expandedGroups[group] && <div className="border-t px-5 pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-3 py-3">
                  <span className="flex-1 text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>Event</span>
                  <span className="w-14 text-center text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>Popup</span>
                  <span className="w-14 text-center text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>Push</span>
                </div>
                {NOTIF_EVENTS.filter((e) => e.group === group && (!e.managerOnly || isManager)).map((e) => (
                  <div key={e.key} className="flex items-center gap-3 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }} data-event={e.key}>
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{e.label}</p>
                      <InfoTip text={e.desc} />
                    </div>
                    <span className="flex w-14 justify-center"><ChannelSwitch label={`${e.label}: popup`} checked={channelOn(e.key, 'popup')} disabled={!prefs.inApp} onChange={() => toggleChannel(e.key, 'popup')} /></span>
                    <span className="flex w-14 justify-center"><ChannelSwitch label={`${e.label}: push`} checked={channelOn(e.key, 'push')} disabled={!prefs.pushEnabled} onChange={() => toggleChannel(e.key, 'push')} /></span>
                  </div>
                ))}
              </div>}
            </div>
          ))}
          {showSalesCrm && (
            <div className="overflow-hidden rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)]" data-testid="notif-matrix-sales-crm">
              <button type="button" aria-expanded={!!expandedGroups['Sales CRM']} onClick={() => setExpandedGroups((current) => ({ ...current, 'Sales CRM': !current['Sales CRM'] }))}
                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-[-2px]">
                <span className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Sales CRM</span>
                <span className="flex items-center gap-2 text-[12px]" style={{ color: 'var(--text-secondary)' }}>{SALES_CRM_NOTIF_EVENTS.length} events {expandedGroups['Sales CRM'] ? <ChevronUp size={16} aria-hidden="true" /> : <ChevronDown size={16} aria-hidden="true" />}</span>
              </button>
              {expandedGroups['Sales CRM'] && <div className="border-t px-5 pb-3" style={{ borderColor: 'var(--border-subtle)' }}>
                <div className="flex items-center gap-3 py-3">
                  <span className="flex-1 text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>Event</span>
                  <span className="w-14 text-center text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>Popup</span>
                </div>
                {SALES_CRM_NOTIF_EVENTS.map((e) => (
                  <div key={e.key} className="flex items-center gap-3 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }} data-event={e.key}>
                    <div className="flex min-w-0 flex-1 items-center gap-1.5">
                      <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>{e.label}</p>
                      <InfoTip text={e.desc} />
                    </div>
                    <span className="flex w-14 justify-center"><ChannelSwitch label={`${e.label}: popup`} checked={channelOn(e.key, 'popup')} disabled={!prefs.inApp} onChange={() => toggleSalesCrmPopup(e.key)} /></span>
                  </div>
                ))}
                <p className="border-t pt-3 text-[12px]" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>The daily overdue follow-up summary (9:30 AM) stays in the bell only.</p>
              </div>}
            </div>
          )}
        </div>

        <div className="space-y-4">
          <SettingsBox title="Delivery">
            <ToggleRow label="Popup alerts" desc="Show a brief on-screen alert for selected events. The bell history remains available." checked={prefs.inApp} onChange={() => toggle('inApp')} />
            <ToggleRow label="System push alerts" desc="Send selected alerts to registered devices, including when Apex OS is in the background." checked={prefs.pushEnabled} onChange={() => toggle('pushEnabled')} />
            {prefs.pushEnabled && (
              <div className="mt-3 rounded-[14px] p-3" style={{ backgroundColor: 'var(--bg-secondary)' }}>
                <p className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>This device</p>
                <p className="mt-1 text-[12px]" role="status" style={{ color: 'var(--text-secondary)' }}>
                  {deviceStatus === 'enabled' ? 'Registered for background system alerts on this device.' : deviceStatus === 'blocked' ? 'Notifications are blocked in this browser. Allow them in browser settings.' : deviceStatus === 'unsupported' ? 'Push alerts are not available in this browser. On iPhone or iPad, add Apex OS to the Home Screen first, then enable notifications from the installed web app.' : deviceStatus === 'checking' ? 'Checking browser permission…' : 'Not registered. Enable this device to receive break alarms even when the Apex tab is closed.'}
                </p>
                {deviceStatus === 'not-enabled' && <button type="button" onClick={enableThisDevice} disabled={enablingDevice || dirty}
                  className={cn(btnPrimary, btnSmall, 'mt-2')}>
                  {enablingDevice ? 'Enabling…' : 'Enable system notifications'}
                </button>}
                {deviceStatus === 'not-enabled' && dirty && <p className="mt-1 text-[12px]" style={{ color: 'var(--text-secondary)' }}>Save your changes first, then enable this device.</p>}
              </div>
            )}
          </SettingsBox>


          <SettingsBox title="Quiet hours" tip="Pause popup and push alerts during this time. Events still appear in the bell.">
            <ToggleRow label="Use quiet hours" desc="Pause alerts between the times below." checked={prefs.quietHoursEnabled} onChange={() => toggle('quietHoursEnabled')} />
            <div className="mt-3 flex items-center gap-3">
              <div className="flex-1">
                <label htmlFor="notification-quiet-from" className="mb-1 block text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>From</label>
                <input id="notification-quiet-from" type="time" disabled={!prefs.quietHoursEnabled} value={prefs.quietFrom} onChange={(e) => setPrefs((p) => ({ ...p, quietFrom: e.target.value }))} className={inputCls} />
              </div>
              <div className="flex-1">
                <label htmlFor="notification-quiet-to" className="mb-1 block text-[12px] font-semibold" style={{ color: 'var(--text-secondary)' }}>To</label>
                <input id="notification-quiet-to" type="time" disabled={!prefs.quietHoursEnabled} value={prefs.quietTo} onChange={(e) => setPrefs((p) => ({ ...p, quietTo: e.target.value }))} className={inputCls} />
              </div>
            </div>
            <p className="mt-2 text-[12px]" style={{ color: 'var(--text-tertiary)' }}>Timezone: {notificationTimezone}</p>
          </SettingsBox>
        </div>
      </div>

      <SettingsBox title="Break warning sound" tip="Preview each sound, then choose the alarm Apex OS plays for break reminders while the app is open. Browser push uses your device’s system sound.">
        <BreakSoundPicker
          value={isBreakSoundId(prefs.breakWarningSound) ? prefs.breakWarningSound : DEFAULT_BREAK_SOUND}
          onChange={(breakWarningSound) => setPrefs((current) => ({ ...current, breakWarningSound }))}

        />
      </SettingsBox>

      {/* Save stays at the end of the page (owner, 2026-11-26): no status strip — the saved
          toast confirms, and the 5-second pop-up reminds about unsaved changes. */}
      <div className="flex justify-end">{saveButton()}</div>
      <UnsavedPopup active={dirty} changeKey={JSON.stringify({ prefs, channels })} message="Unsaved notification changes · save to use them on your other devices" actions={saveButton(true)} />
    </div>
  );
}


// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Company (admin only)
// ─────────────────────────────────────────────────────────────────────────────
function CompanySection() {
  const qc = useQueryClient();
  const { data: remote, isLoading, isError, refetch } = useQuery({
    queryKey: ['settings', 'company'],
    queryFn: () => settingsApi.getCompany() as Promise<any>,
  });
  const [form, setForm] = useState({
    companyName: 'TechnoEdge Learning Services',
    logoUrl: '/brand/technoedge-logo.png',
    contactEmail: 'hr@technoedgels.com',
    website: 'https://www.technoedgels.com/',
    country: 'India',
    timezone: 'Asia/Kolkata',
    currency: 'INR',
    registeredOffice: 'Office No. B-2/201,\nUmang Premiere,\nG.No.677, 687(P), 6 Tal-Haveli,\nDist-Pune, Wagholi-412207,\nMaharashtra, India',
    headOffice: 'Baner Biz Bay,\nOffice No. B-704, B-705 & B-706,\n7th Floor, Laxman Nagar,\nBaner, Pune - 411045,\nMaharashtra, India',
  });

  // Sync from API once loaded
  useEffect(() => {
    if (remote) setForm((current) => ({
      companyName: remote.companyName || current.companyName,
      logoUrl: remote.logoUrl || current.logoUrl,
      contactEmail: remote.contactEmail || current.contactEmail,
      website: remote.website || current.website,
      country: remote.country || current.country,
      timezone: remote.timezone || current.timezone,
      currency: remote.currency || current.currency,
      registeredOffice: remote.registeredOffice || current.registeredOffice,
      headOffice: remote.headOffice || current.headOffice,
    }));
  }, [remote]);

  const save = useMutation({
    mutationFn: (data: any) => settingsApi.updateCompany(data),
    onSuccess: () => {
      toast.success('Organization profile saved');
      qc.invalidateQueries({ queryKey: ['settings', 'company'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to save'),
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate(Object.fromEntries(
      Object.entries(form).map(([key, value]) => [key, value.trim()]),
    ));
  };

  if (isLoading) return <p className="rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 text-sm" role="status">Loading organization profile…</p>;
  if (isError) return <div className="apex-card p-5 text-sm" role="alert">Organization profile could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Retry</button></div>;

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {/* White identity box (owner, 2026-11-26): small logo, name at 28px, chips, Save on the same row. */}
      <section className="flex flex-wrap items-center gap-4 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] px-5 py-4" aria-label="Organization identity preview">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border bg-white p-1.5" style={{ borderColor: 'var(--border-primary)' }}>
          <NextImage src={form.logoUrl} alt="TechnoEdge organization logo" width={40} height={40} className="h-full w-full object-contain" priority />
        </div>
        <div className="min-w-0 flex-1">
          <p className="flex items-center gap-1.5 text-[12px] font-bold uppercase tracking-[0.06em]" style={{ color: 'var(--text-tertiary)' }}>
            Organization identity<InfoTip text="The official identity, contact details and regional defaults used across APEX OS." align="left" />
          </p>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <h2 className="break-words text-[20px] font-bold leading-7" style={{ color: 'var(--text-primary)' }}>{form.companyName}</h2>
            <div className="flex flex-wrap gap-1.5 text-[12px] font-semibold">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent-text)' }}><MapPin size={13} />{form.country}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent-text)' }}><IndianRupee size={13} />{form.currency}</span>
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1" style={{ backgroundColor: 'var(--accent-subtle)', color: 'var(--accent-text)' }}><Clock3 size={13} />{form.timezone === 'Asia/Kolkata' ? 'IST' : form.timezone}</span>
            </div>
          </div>
        </div>
        <span className="flex items-center gap-1.5">
          <InfoTip text="Changes apply to organization-wide records." align="right" />
          <SaveBtn loading={save.isPending} label="Save organization profile" />
        </span>
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-2">
        <SettingsBox title="Organization details" tip="Information shown on official communication and company records.">
          <div className="space-y-4">
            <div><label className={labelCls}>Organization name</label><input required autoComplete="organization" className={inputCls} value={form.companyName} onChange={(e) => setForm((f) => ({ ...f, companyName: e.target.value }))} /></div>
            <div><label className={labelCls}><Mail size={14} />Contact email</label><input required type="email" autoComplete="email" className={inputCls} value={form.contactEmail} onChange={(e) => setForm((f) => ({ ...f, contactEmail: e.target.value }))} /></div>
            <div><label className={labelCls}><Globe2 size={14} />Website</label><input required type="url" autoComplete="url" className={inputCls} value={form.website} onChange={(e) => setForm((f) => ({ ...f, website: e.target.value }))} /></div>
            <a href={form.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-sm font-semibold" style={{ color: 'var(--accent)' }}>
              Visit organization website <ExternalLink size={14} aria-hidden="true" />
            </a>
          </div>
        </SettingsBox>

        <SettingsBox title="Regional defaults" tip="Used for dates, work schedules and financial values.">
          <div className="space-y-4">
            <div><label className={labelCls}>Country</label><input required autoComplete="country-name" className={inputCls} value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} /></div>
            <div>
              <label className={labelCls}>Timezone</label>
              <Select triggerClassName={inputCls} value={form.timezone} onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}>
                <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
                <option value="UTC">Coordinated Universal Time (UTC)</option>
                <option value="America/New_York">America/New_York (EST/EDT)</option>
                <option value="Europe/London">Europe/London (GMT/BST)</option>
                <option value="Asia/Singapore">Asia/Singapore (SGT)</option>
              </Select>
            </div>
            <div>
              <label className={labelCls}>Currency</label>
              <Select triggerClassName={inputCls} value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))}>
                <option value="INR">Indian Rupee (INR ₹)</option>
                <option value="USD">US Dollar (USD $)</option>
                <option value="GBP">Pound Sterling (GBP £)</option>
                <option value="EUR">Euro (EUR €)</option>
              </Select>
            </div>
          </div>
        </SettingsBox>
      </div>

      <SettingsBox title="Office locations" tip="Official addresses used for statutory records and correspondence.">
        <div className="grid gap-4 lg:grid-cols-2">
          <div><label className={labelCls}>Registered office</label><textarea required rows={6} className={inputCls} value={form.registeredOffice} onChange={(e) => setForm((f) => ({ ...f, registeredOffice: e.target.value }))} /></div>
          <div><label className={labelCls}>Head office</label><textarea required rows={6} className={inputCls} value={form.headOffice} onChange={(e) => setForm((f) => ({ ...f, headOffice: e.target.value }))} /></div>
        </div>
      </SettingsBox>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Leave Policy (admin only)
// ─────────────────────────────────────────────────────────────────────────────
function LeavePolicySection({ canEdit = true }: { canEdit?: boolean }) {
  const qc = useQueryClient();
  const { data: remote, isLoading, isError, refetch } = useQuery({
    queryKey: ['settings', 'leave-policy'],
    queryFn: () => settingsApi.getLeavePolicy() as Promise<any>,
  });
  const { data: versions, isError: versionsError } = useQuery({
    queryKey: ['settings', 'leave-policy-versions'],
    queryFn: () => settingsApi.getLeavePolicyVersions() as Promise<any>,
  });
  const [quotas, setQuotas]           = useState({ EMPLOYEE: 12, TEAM_LEAD: 12, MANAGER: 15, INTERN: 6 });
  const [workingDays, setWorkingDays] = useState('Mon–Sat');

  useEffect(() => {
    if (remote) {
      if (remote.quotas)      setQuotas(remote.quotas);
      if (remote.workingDays) setWorkingDays(remote.workingDays);
    }
  }, [remote]);

  const save = useMutation({
    mutationFn: (data: any) => settingsApi.updateLeavePolicy(data),
    onSuccess: () => {
      toast.success('Leave policy saved');
      qc.invalidateQueries({ queryKey: ['settings', 'leave-policy'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to save'),
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate({ quotas, workingDays });
  };

  if (isLoading) return <p className="apex-card p-5 text-sm" role="status">Loading leave settings…</p>;
  if (isError) return <div className="apex-card p-5 text-sm" role="alert">Leave settings could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Retry</button></div>;

  if (!canEdit) return <div className="space-y-5">
    <section className={cardCls}>
      <ReferenceHeading title="Leave policy" description="Review the leave rules currently used by your organization. Policy publishing remains controlled by the leave administration workflow." />
      <div className="grid gap-3 sm:grid-cols-2">
        <ReferenceValue label="Policy authority" value={versions?.leaveAuthorityEnabled ? 'Versioned policy enabled' : 'Legacy allocation'} hint={versions?.leaveAuthorityEnabled ? 'Effective-dated policy rules are authoritative.' : 'Legacy role quotas remain in effect.'} />
        <ReferenceValue label="Working week" value={workingDays} hint="Schedule used for the legacy leave allocation." />
      </div>
    </section>
    <section className={cardCls}>
      <div>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Current policy versions</h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Effective dates and annual entitlements for published policies.</p>
      </div>
      {versionsError ? <p className="text-sm" role="alert">Policy versions could not be loaded.</p> : (versions?.policies ?? []).length === 0
        ? <p className="rounded-xl border p-4 text-sm" style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}>No active versioned leave policy is configured.</p>
        : <div className="space-y-3">{versions.policies.map((policy: any) => <div key={policy.id} className="rounded-xl border p-4" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{policy.name}</p>
              <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Version {policy.version} · {policy.financialYear}</span>
            </div>
            <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Effective {new Date(policy.effectiveFrom).toLocaleDateString('en-IN')}{policy.effectiveTo ? ` to ${new Date(policy.effectiveTo).toLocaleDateString('en-IN')}` : ' with no end date'}</p>
            <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
              <ReferenceValue label="Total paid" value={`${policy.totalPaidLeaves} days`} />
              <ReferenceValue label="Casual" value={`${policy.casualLeaveAllocation} days`} />
              <ReferenceValue label="Emergency" value={`${policy.emergencyLeaveAllocation} days`} />
            </div>
          </div>)}</div>}
    </section>
    {!versions?.leaveAuthorityEnabled && <section className={cardCls}>
      <div>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Legacy annual entitlement</h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Role-based allocations shown while the legacy policy remains authoritative.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.entries(quotas) as [keyof typeof quotas, number][]).map(([role, days]) => <ReferenceValue key={role} label={role.replace('_', ' ')} value={`${days} days`} />)}
      </div>
    </section>}
  </div>;

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {!canEdit && <p className="apex-card p-4 text-sm" role="status" style={{ color: 'var(--text-secondary)' }}>Current legacy quota settings are shown for reference. They are not the effective-dated leave policy. Editing is paused until entitlement rules, impact preview and historical safeguards are confirmed.</p>}
      <div className={cardCls}>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Effective-dated policy versions</h3>
        {versionsError ? <p className="text-sm" role="alert">Policy versions could not be loaded.</p> : <>
          <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>Attendance leave authority: <strong>{versions?.leaveAuthorityEnabled ? 'Enabled' : 'Disabled — legacy allocation applies'}</strong></p>
          {(versions?.policies ?? []).length === 0 ? <p className="text-sm" style={{ color: 'var(--text-secondary)' }}>No versioned leave policy governs today.</p> :
            <div className="space-y-2">{versions.policies.map((policy: any) => <div key={policy.id} className="rounded-lg border p-3 text-sm" style={{ borderColor: 'var(--border-primary)' }}>
              <p className="font-medium" style={{ color: 'var(--text-primary)' }}>{policy.name} · v{policy.version} · {policy.financialYear}</p>
              <p style={{ color: 'var(--text-secondary)' }}>Effective {new Date(policy.effectiveFrom).toLocaleDateString('en-IN')}{policy.effectiveTo ? ` to ${new Date(policy.effectiveTo).toLocaleDateString('en-IN')}` : ''}</p>
              <p style={{ color: 'var(--text-secondary)' }}>Total {policy.totalPaidLeaves} · Casual {policy.casualLeaveAllocation} · Sick {policy.sickLeaveAllocation}</p>
            </div>)}</div>}
        </>}
      </div>
      <div className={cardCls}>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>
          Leave Quotas <span className="text-xs font-normal" style={{ color: 'var(--text-tertiary)' }}>(days/year)</span>
        </h3>
        <div className="grid grid-cols-2 gap-4">
          {(Object.entries(quotas) as [keyof typeof quotas, number][]).map(([role, days]) => (
            <div key={role}>
              <label className={labelCls}>{role.replace('_', ' ')}</label>
              <input type="number" min={0} max={365} className={inputCls} value={days} disabled={!canEdit}
                onChange={(e) => setQuotas((q) => ({ ...q, [role]: Number(e.target.value) }))} />
            </div>
          ))}
        </div>
      </div>
      <div className={cardCls}>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Working Schedule</h3>
        {!canEdit && (
          <p className="text-xs mb-2" style={{ color: 'var(--text-tertiary)' }}>Read-only — contact your admin to change the schedule.</p>
        )}
        <div>
          <label className={labelCls}>Working Days</label>
          <Select
            value={workingDays}
            onChange={(e) => canEdit && setWorkingDays(e.target.value)}
            disabled={!canEdit}
            triggerClassName={`${inputCls} ${!canEdit ? 'opacity-60 cursor-not-allowed' : ''}`}
          >
            <option value="Mon–Fri">Mon–Fri (5 days)</option>
            <option value="Mon–Sat">Mon–Sat (6 days)</option>
            <option value="Mon–Sun">Mon–Sun (7 days)</option>
          </Select>
        </div>
        {canEdit && <SaveBtn loading={save.isPending} />}
      </div>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: SLA (admin only)
// ─────────────────────────────────────────────────────────────────────────────
function SlaSection({ canEdit = true }: { canEdit?: boolean }) {
  const qc = useQueryClient();
  const { data: remote, isLoading, isError, refetch } = useQuery({
    queryKey: ['settings', 'sla'],
    queryFn: () => settingsApi.getSla() as Promise<any>,
  });
  const [sla, setSla]           = useState({ URGENT: 4, HIGH: 8, MEDIUM: 24, LOW: 72 });
  const [reviewSla, setReviewSla] = useState({ URGENT: 2, HIGH: 4, MEDIUM: 24, LOW: 48 });

  useEffect(() => {
    if (!remote || !Object.keys(remote).length) return;
    const { reviewSla: rv, ...exec } = remote;
    setSla((s) => ({ ...s, ...exec }));
    if (rv) setReviewSla((s) => ({ ...s, ...rv }));
  }, [remote]);

  const save = useMutation({
    mutationFn: (data: any) => settingsApi.updateSla(data),
    onSuccess: () => {
      toast.success('SLA settings saved');
      qc.invalidateQueries({ queryKey: ['settings', 'sla'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to save'),
  });

  const priorityColor: Record<string, string> = {
    URGENT: 'text-red-600', HIGH: 'text-orange-600', MEDIUM: 'text-blue-600', LOW: 'text-slate-500',
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    save.mutate({ ...sla, reviewSla });
  };

  if (isLoading) return <p className="apex-card p-5 text-sm" role="status">Loading SLA settings…</p>;
  if (isError) return <div className="apex-card p-5 text-sm" role="alert">SLA settings could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Retry</button></div>;

  if (!canEdit) return <div className="space-y-5">
    <section className={cardCls}>
      <ReferenceHeading title="Service levels" description="Review the response and decision targets applied to tickets. Changes require a versioned policy with an effective date and impact review." />
    </section>
    <section className={cardCls}>
      <div>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Ticket response targets</h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Maximum elapsed time before active work is treated as overdue.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.entries(sla) as [keyof typeof sla, number][]).map(([priority, hours]) => <ReferenceValue key={priority} label={priority} value={`${hours} hours`} />)}
      </div>
    </section>
    <section className={cardCls}>
      <div>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Review decision targets</h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Maximum time for an assigned reviewer to approve or reject submitted work.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {(Object.entries(reviewSla) as [keyof typeof reviewSla, number][]).map(([priority, hours]) => <ReferenceValue key={priority} label={priority} value={`${hours} hours`} />)}
      </div>
    </section>
  </div>;

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {!canEdit && <p className="apex-card p-4 text-sm" role="status" style={{ color: 'var(--text-secondary)' }}>These are the current SLA hours. Publishing a new policy needs an effective date, impact check and historical-ticket safeguards; edits are not enabled yet.</p>}
      <div className={cardCls}>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Execution SLA — Response Hours</h3>
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Hours allowed for the work, by priority. Used for the SLA % and on-time figures; a ticket is overdue only when its due date has passed.</p>
        <div className="grid grid-cols-2 gap-4">
          {(Object.entries(sla) as [keyof typeof sla, number][]).map(([priority, hours]) => (
            <div key={priority}>
              <label className={cn(labelCls, priorityColor[priority])}>{priority}</label>
              <div className="relative">
                <input type="number" min={1} className={inputCls} value={hours} disabled={!canEdit}
                  onChange={(e) => setSla((s) => ({ ...s, [priority]: Number(e.target.value) }))} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: 'var(--text-tertiary)' }}>hrs</span>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className={cardCls}>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Review SLA — Reviewer Deadline</h3>
        <p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Max hours a reviewer has to approve/reject after submission, by priority.</p>
        <div className="grid grid-cols-2 gap-4">
          {(Object.entries(reviewSla) as [keyof typeof reviewSla, number][]).map(([priority, hours]) => (
            <div key={priority}>
              <label className={cn(labelCls, priorityColor[priority])}>{priority}</label>
              <div className="relative">
                <input type="number" min={1} className={inputCls} value={hours} disabled={!canEdit}
                  onChange={(e) => setReviewSla((s) => ({ ...s, [priority]: Number(e.target.value) }))} />
                <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs pointer-events-none" style={{ color: 'var(--text-tertiary)' }}>hrs</span>
              </div>
            </div>
          ))}
        </div>
        {canEdit && <SaveBtn loading={save.isPending} />}
      </div>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Workday Policy (admin only)
// ─────────────────────────────────────────────────────────────────────────────
function WorkdayPolicySection({ canEdit = true }: { canEdit?: boolean }) {
  const qc = useQueryClient();
  const { data: remote, isLoading, isError, refetch } = useQuery({
    queryKey: ['settings', 'workday-policy'],
    queryFn: () => settingsApi.getWorkdayPolicy() as Promise<any>,
  });

  const [form, setForm] = useState({
    timezone: 'Asia/Kolkata',
    minimumWorkdayMinutes: 540,
    employeeTiming: { start: '09:30', end: '18:30', flexible: false },
    tlTiming: { entryStart: '09:30', entryEnd: '10:30', exitStart: '18:30', exitEnd: '19:30', minimumWorkdayMinutes: 540 },
    managerTiming: { flexible: true },
    autoClose: true,
    autoCloseTime: '23:59',
  });

  useEffect(() => {
    if (remote) setForm((f) => ({ ...f, ...remote }));
  }, [remote]);

  const save = useMutation({
    mutationFn: (data: any) => settingsApi.updateWorkdayPolicy(data),
    onSuccess: () => {
      toast.success('Workday policy saved');
      qc.invalidateQueries({ queryKey: ['settings', 'workday-policy'] });
    },
    onError: (err: any) => toast.error(err?.message || 'Failed to save'),
  });

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    if (form.minimumWorkdayMinutes <= 0) return toast.error('Minimum workday must be > 0');
    save.mutate(form);
  };

  const update = (key: keyof typeof form, val: any) => setForm((f) => ({ ...f, [key]: val }));
  const updateNested = (parent: 'employeeTiming' | 'tlTiming', key: string, val: any) =>
    setForm((f) => ({ ...f, [parent]: { ...(f[parent] as any), [key]: val } }));

  if (isLoading) return <p className="apex-card p-5 text-sm" role="status">Loading workday settings…</p>;
  if (isError) return <div className="apex-card p-5 text-sm" role="alert">Workday settings could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Retry</button></div>;

  if (!canEdit) return <div className="space-y-5">
    <section className={cardCls}>
      <ReferenceHeading title="Work schedule" description="Review the standard attendance schedule by role. Publishing changes requires an effective date and checks against closed attendance and payroll periods." />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <ReferenceValue label="Timezone" value={form.timezone} />
        <ReferenceValue label="Minimum workday" value={`${form.minimumWorkdayMinutes} minutes`} />
        <ReferenceValue label="Automatic close" value={form.autoClose ? `Enabled at ${form.autoCloseTime}` : 'Disabled'} />
      </div>
    </section>
    <section className={cardCls}>
      <div>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Role schedules</h3>
        <p className="mt-1 text-sm" style={{ color: 'var(--text-secondary)' }}>Expected workday windows used for attendance insights and exceptions.</p>
      </div>
      <div className="divide-y rounded-xl border" style={{ borderColor: 'var(--border-subtle)' }}>
        <div className="grid gap-2 p-4 sm:grid-cols-[1.2fr_1fr] sm:items-center">
          <div><p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Employees and interns</p><p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Standard fixed schedule</p></div>
          <p className="text-sm sm:text-right" style={{ color: 'var(--text-secondary)' }}>{form.employeeTiming?.start ?? '—'}–{form.employeeTiming?.end ?? '—'}</p>
        </div>
        <div className="grid gap-2 p-4 sm:grid-cols-[1.2fr_1fr] sm:items-center">
          <div><p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Team leads</p><p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Flexible entry and exit windows</p></div>
          <p className="text-sm sm:text-right" style={{ color: 'var(--text-secondary)' }}>Entry {form.tlTiming?.entryStart ?? '—'}–{form.tlTiming?.entryEnd ?? '—'} · Exit {form.tlTiming?.exitStart ?? '—'}–{form.tlTiming?.exitEnd ?? '—'}</p>
        </div>
        <div className="grid gap-2 p-4 sm:grid-cols-[1.2fr_1fr] sm:items-center">
          <div><p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Managers and administrators</p><p className="text-xs" style={{ color: 'var(--text-tertiary)' }}>Leadership schedule</p></div>
          <p className="text-sm sm:text-right" style={{ color: 'var(--text-secondary)' }}>{form.managerTiming?.flexible ? 'Flexible timing' : 'Fixed timing'}</p>
        </div>
      </div>
    </section>
  </div>;

  return (
    <form onSubmit={handleSave} className="space-y-4">
      {!canEdit && <p className="apex-card p-4 text-sm" role="status" style={{ color: 'var(--text-secondary)' }}>Current schedule values are shown for reference. Policy publication is paused until effective dates, impact preview and payroll-closed history checks are in place.</p>}
      <div className={cardCls}>
        <h3 className="font-semibold" style={{ color: 'var(--text-primary)' }}>Workday Policy</h3>
        {!canEdit && (
          <p className="text-xs mb-2" style={{ color: 'var(--text-tertiary)' }}>Read-only — contact your admin to change workday policies.</p>
        )}

        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className={labelCls}>Company Timezone</label>
            <Select triggerClassName={inputCls} value={form.timezone} onChange={(e) => canEdit && update('timezone', e.target.value)} disabled={!canEdit}>
              <option value="Asia/Kolkata">Asia/Kolkata (IST)</option>
              <option value="UTC">Coordinated Universal Time (UTC)</option>
              <option value="America/New_York">America/New_York (EST/EDT)</option>
            </Select>
          </div>
          <div>
            <label className={labelCls}>Minimum Workday (minutes)</label>
            <input type="number" min={1} className={inputCls} value={form.minimumWorkdayMinutes} onChange={(e) => canEdit && update('minimumWorkdayMinutes', Number(e.target.value))} disabled={!canEdit} />
          </div>
        </div>

        <div className="pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <h4 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-secondary)' }}>Employee / Intern Timing</h4>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Expected Start</label>
              <input type="time" className={inputCls} value={form.employeeTiming.start} onChange={(e) => canEdit && updateNested('employeeTiming', 'start', e.target.value)} disabled={!canEdit} required />
            </div>
            <div>
              <label className={labelCls}>Expected End</label>
              <input type="time" className={inputCls} value={form.employeeTiming.end} onChange={(e) => canEdit && updateNested('employeeTiming', 'end', e.target.value)} disabled={!canEdit} required />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <h4 className="text-sm font-semibold mb-3" style={{ color: 'var(--text-secondary)' }}>Team Lead Timing</h4>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className={labelCls}>Entry Window Start</label>
              <input type="time" className={inputCls} value={form.tlTiming.entryStart} onChange={(e) => canEdit && updateNested('tlTiming', 'entryStart', e.target.value)} disabled={!canEdit} required />
            </div>
            <div>
              <label className={labelCls}>Entry Window End</label>
              <input type="time" className={inputCls} value={form.tlTiming.entryEnd} onChange={(e) => canEdit && updateNested('tlTiming', 'entryEnd', e.target.value)} disabled={!canEdit} required />
            </div>
            <div>
              <label className={labelCls}>Exit Window Start</label>
              <input type="time" className={inputCls} value={form.tlTiming.exitStart} onChange={(e) => canEdit && updateNested('tlTiming', 'exitStart', e.target.value)} disabled={!canEdit} required />
            </div>
            <div>
              <label className={labelCls}>Exit Window End</label>
              <input type="time" className={inputCls} value={form.tlTiming.exitEnd} onChange={(e) => canEdit && updateNested('tlTiming', 'exitEnd', e.target.value)} disabled={!canEdit} required />
            </div>
            <div>
              <label className={labelCls}>TL Minimum Workday (minutes)</label>
              <input type="number" min={1} className={inputCls} value={form.tlTiming.minimumWorkdayMinutes} onChange={(e) => canEdit && updateNested('tlTiming', 'minimumWorkdayMinutes', Number(e.target.value))} disabled={!canEdit} />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <h4 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Manager / Admin / SuperAdmin Timing</h4>
          <span className="px-3 py-1 bg-blue-100 text-blue-700 font-medium text-xs rounded-full">Flexible timing enabled</span>
          <p className="text-xs mt-1.5" style={{ color: 'var(--text-tertiary)' }}>
            Flexible timing means this role has no fixed expected start/end window — Auto Close below still applies to this role when enabled.
          </p>
        </div>

        <div className="pt-4 border-t flex items-center justify-between" style={{ borderColor: 'var(--border-subtle)' }}>
          <div>
            <p className="text-sm font-medium" style={{ color: 'var(--text-primary)' }}>Auto Close</p>
            <p className="text-xs mt-0.5" style={{ color: 'var(--text-tertiary)' }}>If enabled, Apex OS closes every open workday — including Manager, Admin, and SuperAdmin — at Auto Close Time below.</p>
          </div>
          <Toggle checked={form.autoClose} onChange={(v) => update('autoClose', v)} disabled={!canEdit} />
        </div>

        {form.autoClose && (
          <div className="pt-3 pb-1">
            <label className={labelCls}>Auto Close Time</label>
            <input type="time" className={inputCls} value={form.autoCloseTime} onChange={(e) => canEdit && update('autoCloseTime', e.target.value)} disabled={!canEdit} required />
          </div>
        )}


        <div className="pt-4 border-t" style={{ borderColor: 'var(--border-subtle)' }}>
          <h4 className="text-sm font-semibold mb-2" style={{ color: 'var(--text-secondary)' }}>Individual User Timing Overrides</h4>
          <div className="p-4 bg-slate-50 border border-slate-200 rounded-lg text-slate-500 text-sm italic text-center">
            Coming next: assign custom office timings for specific users.
          </div>
        </div>

        {canEdit && <SaveBtn loading={save.isPending} />}
      </div>
    </form>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Ticket Classification (admin only)
// ─────────────────────────────────────────────────────────────────────────────
function TaskTypesSettings() {
  const [selectedDeptId, setSelectedDeptId] = useState<string | null>(null); // null = Global
  const [taxonomySearch, setTaxonomySearch] = useState('');
  const [editing, setEditing] = useState<{ kind: 'type' | 'subtype'; id: string; typeId?: string; name: string } | null>(null);
  const { data: allTypesRaw, refetch, isLoading, isError } = useQuery({
    queryKey: ['task-types-all'],
    queryFn: () => taskTypesApi.getAll() as Promise<any[]>,
  });
  const { data: departmentsRaw } = useQuery({
    // Organization settings cover every department.
    queryKey: ['departments', 'all'],
    queryFn: () => departmentsApi.getAllCompany() as Promise<any[]>,
  });

  const allTypes: any[] = Array.isArray(allTypesRaw) ? allTypesRaw : [];
  const departments: any[] = Array.isArray(departmentsRaw) ? departmentsRaw : [];

  const [addTypeModal, setAddTypeModal] = useState(false);
  const [newTypeName, setNewTypeName] = useState('');
  const [addingSubtypeFor, setAddingSubtypeFor] = useState<string | null>(null);
  const [newSubtypeName, setNewSubtypeName] = useState('');
  const { confirm, dialog } = useConfirmDialog();

  // Filter types for selected dept
  const deptTypes = allTypes.filter((t: any) =>
    (selectedDeptId === null ? t.isGlobal : t.departmentId === selectedDeptId) &&
    (!taxonomySearch.trim() || `${t.name} ${(t.subtypes ?? []).map((subtype: any) => subtype.name).join(' ')}`.toLowerCase().includes(taxonomySearch.toLowerCase().trim()))
  );

  const deptList = [
    { id: null, name: 'Global' },
    ...departments,
  ];

  const handleAddType = async () => {
    if (!newTypeName.trim()) return;
    try {
      await taskTypesApi.create({
        name: newTypeName.trim(),
        departmentId: selectedDeptId || undefined,
        isGlobal: selectedDeptId === null,
      });
      setNewTypeName('');
      setAddTypeModal(false);
      refetch();
      toast.success('Ticket type added');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add type');
    }
  };

  const handleAddSubtype = async (typeId: string) => {
    if (!newSubtypeName.trim()) return;
    try {
      await taskTypesApi.createSubtype(typeId, { name: newSubtypeName.trim() });
      setNewSubtypeName('');
      setAddingSubtypeFor(null);
      refetch();
      toast.success('Subtype added');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to add subtype');
    }
  };

  const handleDeleteType = async (id: string) => {
    // Apex pop-up instead of the browser box (owner, 2026-11-26); same question, same result.
    const type = allTypes.find((t: any) => t.id === id);
    const count = type?.subtypes?.length ?? 0;
    if (!(await confirm({ title: 'Delete ticket type?', message: `${type?.name ?? 'This type'} and ${count === 1 ? 'its 1 subtype' : `all its ${count} subtypes`} will be deleted.`, confirmLabel: 'Delete' }))) return;
    try {
      await taskTypesApi.deleteType(id);
      refetch();
      toast.success('Ticket type deleted');
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete type');
    }
  };

  const handleDeleteSubtype = async (typeId: string, subtypeId: string) => {
    // Asks first (owner, 2026-11-26) — it used to remove at once.
    const type = allTypes.find((t: any) => t.id === typeId);
    const sub = type?.subtypes?.find((x: any) => x.id === subtypeId);
    if (!(await confirm({ title: 'Remove subtype?', message: `"${sub?.name ?? 'This subtype'}" will be removed from ${type?.name ?? 'this type'}.`, confirmLabel: 'Remove' }))) return;
    try {
      await taskTypesApi.deleteSubtype(typeId, subtypeId);
      refetch();
    } catch (err: any) {
      toast.error(err?.message || 'Failed to delete subtype');
    }
  };

  const saveEdit = async () => {
    if (!editing?.name.trim()) return toast.error('Name is required');
    try {
      if (editing.kind === 'type') await taskTypesApi.updateType(editing.id, { name: editing.name.trim() });
      else await taskTypesApi.updateSubtype(editing.typeId!, editing.id, { name: editing.name.trim() });
      setEditing(null);
      refetch();
      toast.success('Ticket classification updated');
    } catch (error: any) { toast.error(error?.message || 'Could not update task classification'); }
  };

  if (isLoading) return <p className="apex-card p-5 text-sm" role="status">Loading ticket types…</p>;
  if (isError) return <div className="apex-card p-5 text-sm" role="alert">Ticket types could not be loaded. <button type="button" className="underline" onClick={() => refetch()}>Retry</button></div>;

  return (
    <SettingsBox title="Ticket classification" tip="Define the live types and subtypes used to classify tickets by department. These choices appear in ticket creation for the selected department."
      right={<input className="apex-input w-full sm:w-[260px]" value={taxonomySearch} onChange={(event) => setTaxonomySearch(event.target.value)} placeholder="Search ticket types or subtypes" aria-label="Search ticket types and subtypes" />}>
      {dialog}
      <div className="flex flex-col gap-4 md:flex-row">
        {/* Department list sidebar */}
        <div className="w-full flex-shrink-0 rounded-[14px] border border-[var(--border-primary)] p-2 md:w-[200px]">
          <p className="text-xs font-semibold uppercase tracking-wide mb-2" style={{ color: 'var(--text-tertiary)' }}>Department</p>
          <ul className="space-y-0.5">
            {deptList.map((d: any) => {
              const isActive = selectedDeptId === d.id;
              return (
                <li key={d.id ?? 'global'}>
                  <button
                    onClick={() => setSelectedDeptId(d.id)}
                    className="w-full text-left px-3 py-2 rounded-[12px] text-[14px] transition-colors"
                    style={{
                      backgroundColor: isActive ? 'var(--accent-subtle)' : 'transparent',
                      color: isActive ? 'var(--accent)' : 'var(--text-secondary)',
                      fontWeight: isActive ? 700 : 400,
                    }}
                    onMouseEnter={(e) => { if (!isActive) e.currentTarget.style.backgroundColor = 'var(--bg-tertiary)'; }}
                    onMouseLeave={(e) => { if (!isActive) e.currentTarget.style.backgroundColor = 'transparent'; }}
                  >
                    {d.name}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>

        {/* Types list */}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between mb-3">
            <p className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>
              {selectedDeptId === null ? 'Global' : deptList.find((d: any) => d.id === selectedDeptId)?.name} types
            </p>
            <button type="button" onClick={() => setAddTypeModal(true)} className={cn(btnPrimary, btnSmall)}>
              <Plus size={16} aria-hidden="true" />Add type
            </button>
          </div>

          {deptTypes.length === 0 ? (
            <p className="text-sm py-4" style={{ color: 'var(--text-tertiary)' }}>No ticket types yet.</p>
          ) : (
            <div className="space-y-3">
              {deptTypes.map((type: any) => (
                <div key={type.id} className="rounded-[14px] border border-[var(--border-primary)] p-3">
                  <div className="flex items-center justify-between mb-2">
                    <div className="flex items-center gap-2">
                      {editing?.kind === 'type' && editing.id === type.id
                        ? <input className="apex-input max-w-48 text-sm" value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') saveEdit(); if (event.key === 'Escape') setEditing(null); }} aria-label="Edit ticket type name" />
                        : <span className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>{type.name}</span>}
                      <span className="text-xs" style={{ color: 'var(--text-tertiary)' }}>{type.subtypes?.length ?? 0} subtypes</span>
                    </div>
                    <div className="flex items-center gap-2">
                      {editing?.kind === 'type' && editing.id === type.id
                        ? <><button type="button" onClick={saveEdit} className={cn(btnPrimary, btnSmall)}>Save</button><button type="button" onClick={() => setEditing(null)} className={cn(btnOutline, btnSmall)}>Cancel</button></>
                        : <button type="button" onClick={() => setEditing({ kind: 'type', id: type.id, name: type.name })} className={cn(btnOutline, btnSmall)}><PencilLine size={14} aria-hidden="true" />Edit</button>}
                      <button type="button"
                        onClick={() => { setAddingSubtypeFor(type.id); setNewSubtypeName(''); }}
                        className={cn(btnOutline, btnSmall)}
                      >
                        <Plus size={14} aria-hidden="true" />Subtype
                      </button>
                      <button type="button"
                        onClick={() => handleDeleteType(type.id)}
                        className={cn(btnDanger, btnSmall)}
                      >
                        <Trash2 size={14} aria-hidden="true" />Delete
                      </button>
                    </div>
                  </div>

                  {/* Subtypes */}
                  {type.subtypes?.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 mb-2">
                      {type.subtypes.map((sub: any) => (
                        <span
                          key={sub.id}
                          className="flex items-center gap-1.5 rounded-full border border-[var(--border-primary)] px-2.5 py-1 text-[12px] font-semibold"
                          style={{ backgroundColor: 'var(--bg-tertiary)', color: 'var(--text-secondary)' }}
                        >
                          {editing?.kind === 'subtype' && editing.id === sub.id
                            ? <><input className="apex-input max-w-28 text-xs" value={editing.name} onChange={(event) => setEditing({ ...editing, name: event.target.value })} onKeyDown={(event) => { if (event.key === 'Enter') saveEdit(); if (event.key === 'Escape') setEditing(null); }} aria-label="Edit subtype name" /><button type="button" onClick={saveEdit} aria-label="Save subtype">✓</button></>
                            : <><span>{sub.name}</span><button type="button" onClick={() => setEditing({ kind: 'subtype', id: sub.id, typeId: type.id, name: sub.name })} aria-label={`Edit ${sub.name}`} style={{ color: 'var(--accent)' }}>Edit</button></>}
                          <button type="button"
                            onClick={() => handleDeleteSubtype(type.id, sub.id)}
                            aria-label={`Remove ${sub.name}`}
                            className="ml-0.5 hover:text-[#B91C1C]"
                            style={{ color: 'var(--text-tertiary)' }}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Add subtype inline */}
                  {addingSubtypeFor === type.id && (
                    <div className="flex items-center gap-2 mt-2">
                      <input
                        autoFocus
                        type="text"
                        value={newSubtypeName}
                        onChange={(e) => setNewSubtypeName(e.target.value)}
                        onKeyDown={(e) => { if (e.key === 'Enter') handleAddSubtype(type.id); if (e.key === 'Escape') setAddingSubtypeFor(null); }}
                        placeholder="Subtype name..."
                        className="flex-1 px-2 py-1 text-xs rounded apex-input"
                        style={{ padding: '0.25rem 0.5rem' }}
                      />
                      <button type="button" onClick={() => handleAddSubtype(type.id)} className={cn(btnPrimary, btnSmall)}>Add</button>
                      <button type="button" onClick={() => setAddingSubtypeFor(null)} className={cn(btnOutline, btnSmall)}>Cancel</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Add Type Modal */}
          {addTypeModal && (
            <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
              <div className="w-96 max-w-[calc(100vw-32px)] rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-5 shadow-xl">
                <h3 className="mb-4 text-[20px] font-bold" style={{ color: 'var(--text-primary)' }}>Add ticket type</h3>
                <input
                  autoFocus
                  type="text"
                  value={newTypeName}
                  onChange={(e) => setNewTypeName(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleAddType(); }}
                  placeholder="Type name..."
                  className="apex-input mb-4"
                />
                <div className="flex gap-2 justify-end">
                  <button type="button" onClick={() => setAddTypeModal(false)} className={btnOutline}>Cancel</button>
                  <button type="button" onClick={handleAddType} className={btnPrimary}>Add type</button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </SettingsBox>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// SECTION: Appearance (personal display controls and organization defaults)
// ─────────────────────────────────────────────────────────────────────────────
type DisplayDraft = {
  theme: ThemeChoice;
  accent: AccentId;
  fontSize: 'small' | 'medium' | 'large';
  compact: boolean;
  contrast: boolean;
  reduceMotion: boolean;
  sidebarDensity: 'comfortable' | 'compact';
};

const HOME_THEME_OPTIONS = [
  { id: 'blue', name: 'TechnoEdge Blue', desc: 'Blue glass home page', kind: 'light' },
  { id: 'green', name: 'TechnoEdge Green', desc: 'Green glass home page', kind: 'green' },
  // For the public home page only. The app itself has no dark choice in Settings.
  { id: 'dark', name: 'TechnoEdge Dark', desc: 'Black, lime and silver home page', kind: 'lime' },
] as const;
type HomeTheme = (typeof HOME_THEME_OPTIONS)[number]['id'];

/** Super Admin only: the public home page theme. Saves on click, separately from the display draft above it. */
function DefaultHomeThemeSetting() {
  const [value, setValue] = useState<HomeTheme | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    settingsApi.getHomeTheme()
      .then(({ theme }) => { if (active) setValue(theme); })
      .catch(() => { if (active) toast.error('Could not load the default home theme'); });
    return () => { active = false; };
  }, []);

  const choose = async (theme: HomeTheme) => {
    if (theme === value) return;
    setSaving(true);
    try {
      const saved = await settingsApi.updateHomeTheme(theme);
      setValue(saved.theme);
      toast.success('Default home theme saved');
    } catch {
      toast.error('Could not save the default home theme');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div role="group" aria-labelledby="default-home-theme">
      <h3 id="default-home-theme" className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Default home theme</h3>
      <p className="mb-3 mt-0.5 text-[12px]" style={{ color: 'var(--text-secondary)' }}>Shown on the public home page to visitors and to anyone who hasn&apos;t picked a theme.</p>
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {HOME_THEME_OPTIONS.map((t) => (
          <ThemeCard key={t.id} name={t.name} desc={t.desc} kind={t.kind} selected={value === t.id} disabled={saving} onSelect={() => choose(t.id)} ariaLabel={`Default home theme: ${t.name}`} />
        ))}
      </div>
    </div>
  );
}

function AppearanceSettings({ mode }: { mode: 'personal' | 'company' }) {
  const { user } = useAuthStore();
  const userId = user?.id;
  const { theme, accent, setTheme, setAccent, setCompanyDefaults } = useTheme(userId);
  const roleName = (user?.role as any)?.name ?? '';
  const isAdmin = ['SUPER_ADMIN', 'ADMIN'].includes(roleName);

  const [companyTheme, setCompanyThemeState] = useState<ThemeId>('technoedge-light');
  const [companyAccent, setCompanyAccentState] = useState<AccentId>('royal-blue');
  const [savingDefaults, setSavingDefaults] = useState(false);
  const [saved, setSaved] = useState<DisplayDraft | null>(null);
  const [draft, setDraft] = useState<DisplayDraft | null>(null);

  useEffect(() => {
    settingsApi.getCompany().then((company: any) => {
      const savedTheme: ThemeId = company?.defaultTheme === 'john-wick-dark' ? 'john-wick-dark' : 'technoedge-light';
      const savedAccent: AccentId = ['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'].includes(company?.defaultAccent)
        ? company.defaultAccent : 'royal-blue';
      setCompanyThemeState(savedTheme);
      setCompanyAccentState(savedAccent);
      setCompanyDefaults(savedTheme, savedAccent);
    }).catch(() => { /* Device-local defaults remain available offline. */ });
  }, [setCompanyDefaults, userId]);

  useEffect(() => {
    if (!userId || mode !== 'personal') return;
    const size = readAppearancePreference(userId, 'font-size');
    const next: DisplayDraft = {
      theme, accent,
      fontSize: size === 'small' || size === 'large' ? size : 'medium',
      compact: readAppearancePreference(userId, 'compact') === 'true',
      contrast: readAppearancePreference(userId, 'contrast') === 'more',
      reduceMotion: readAppearancePreference(userId, 'motion') === 'reduce',
      sidebarDensity: readAppearancePreference(userId, 'sidebar-density') === 'compact' ? 'compact' : 'comfortable',
    };
    setSaved(next);
    setDraft(next);
  }, [accent, mode, theme, userId]);

  useEffect(() => {
    if (!draft || mode !== 'personal') return;
    const root = document.documentElement;
    root.setAttribute('data-theme', resolveTheme(draft.theme));
    root.setAttribute('data-accent', ACCENT_PICKER_ENABLED ? draft.accent : DEFAULT_ACCENT);
    root.setAttribute('data-font-size', draft.fontSize);
    root.setAttribute('data-compact', String(draft.compact));
    root.setAttribute('data-contrast', draft.contrast ? 'more' : 'normal');
    root.setAttribute('data-motion', draft.reduceMotion ? 'reduce' : 'normal');
    root.setAttribute('data-sidebar-density', draft.sidebarDensity);
  }, [draft, mode]);

  useEffect(() => () => applyAppearanceForUser(userId), [userId]);

  const updateDraft = (changes: Partial<DisplayDraft>) => setDraft((current) => current ? { ...current, ...changes } : current);
  const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  const applyDraft = () => {
    if (!userId || !draft) return;
    writeAppearancePreference(userId, THEME_CHOICE_KEY, draft.theme);
    writeAppearancePreference(userId, 'accent', draft.accent);
    writeAppearancePreference(userId, 'font-size', draft.fontSize);
    writeAppearancePreference(userId, 'compact', String(draft.compact));
    writeAppearancePreference(userId, 'contrast', draft.contrast ? 'more' : 'normal');
    writeAppearancePreference(userId, 'motion', draft.reduceMotion ? 'reduce' : 'normal');
    writeAppearancePreference(userId, 'sidebar-density', draft.sidebarDensity);
    setTheme(draft.theme);
    setAccent(draft.accent);
    setSaved({ ...draft });
    toast.success('Display settings saved');
  };

  const THEMES = [
    // Two themes only (owner, 8 Dec 2026): Green is the default; Light is renamed TechnoEdge Blue
    // (id kept so saved choices still work). Dark and Follow device were removed.
    { id: 'technoedge-green', name: 'TechnoEdge Green', desc: 'Green and black', preview: { bg: '#F8FCFA', sidebar: '#000000', accent: '#0B7A58' }, active: true },
    { id: 'technoedge-light', name: 'TechnoEdge Blue', desc: 'Clean professional', preview: { bg: '#f8fafc', sidebar: '#ffffff', accent: '#2563eb' }, active: true },
  ] as const;

  const ACCENTS = [
    { id: 'royal-blue', color: '#18468B', name: 'Blue' }, // the button blue (owner, 2026-11-26); id kept for saved choices
    { id: 'emerald',    color: '#047857', name: 'Emerald' },
    { id: 'violet',     color: '#2E7FC4', name: 'Sky' }, // id kept so saved choices still work
    { id: 'gold',       color: '#8a6900', name: 'Gold' },
    { id: 'crimson',    color: '#dc2626', name: 'Crimson' },
    { id: 'slate',      color: '#475569', name: 'Slate' },
  ] as const;

  const accentName = ACCENTS.find((item) => item.id === draft?.accent)?.name ?? 'Blue';
  const discard = () => { setDraft(saved); applyAppearanceForUser(userId); };
  const resetToDefaults = () => updateDraft({
    theme: 'technoedge-green', // the default theme (owner, 8 Dec 2026)
    accent: (['royal-blue', 'emerald', 'violet', 'gold', 'crimson', 'slate'].includes(localStorage.getItem('apex-company-accent') || '') ? localStorage.getItem('apex-company-accent') : 'royal-blue') as AccentId,
    fontSize: 'medium', compact: false, contrast: false, reduceMotion: false, sidebarDensity: 'comfortable',
  });

  return (
    <div className="space-y-4">
      {mode === 'personal' && <>
      <SettingsBox title="Display & theme" tip="Choose a comfortable, readable workspace. Preview changes here, then apply to save for your account on this browser.">
        <div className="space-y-6">
          {/* Theme — each card carries its own workspace preview (owner, 2026-11-26). */}
          <div>
            <h3 className="mb-3 flex items-center gap-1.5 text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Theme<InfoTip text="Choose TechnoEdge Green or TechnoEdge Blue." /></h3>
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
              {THEMES.map((t) => (
                <ThemeCard key={t.id} name={t.name} desc={t.desc} kind={t.id === 'technoedge-green' ? 'green' : 'light'} selected={draft?.theme === t.id} disabled={!t.active} onSelect={() => updateDraft({ theme: t.id as ThemeChoice })} accentName={ACCENT_PICKER_ENABLED ? accentName : undefined} />
              ))}
            </div>
          </div>

          {roleName === 'SUPER_ADMIN' && <DefaultHomeThemeSetting />}

          {/* Accent colour (hidden 10 Dec; see ACCENT_PICKER_ENABLED) */}
          {ACCENT_PICKER_ENABLED && <div>
            <h3 className="mb-3 flex items-center gap-1.5 text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Accent colour<InfoTip text="Used for highlights, active states, and your avatar ring" /></h3>
            <div className="flex flex-wrap items-center gap-3">
              {ACCENTS.map((a) => (
                <button
                  key={a.id}
                  type="button"
                  aria-label={`${a.name} accent`}
                  aria-pressed={draft?.accent === a.id}
                  onClick={() => updateDraft({ accent: a.id as AccentId })}
                  title={a.name}
                  className="relative flex items-center justify-center transition-transform hover:scale-110 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
                  style={{ width: 36, height: 36, borderRadius: '50%', backgroundColor: a.color, boxShadow: draft?.accent === a.id ? `0 0 0 3px var(--surface-card), 0 0 0 5px ${a.color}` : 'none' }}
                >
                  {draft?.accent === a.id && <Check size={16} strokeWidth={2.4} className="text-white" aria-hidden="true" />}
                </button>
              ))}
            </div>
          </div>}

          <WidgetAppearanceSetting userId={userId} toggle={(checked, onChange) => <Toggle checked={checked} onChange={onChange} label="Show workday widget" />} />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="flex items-center gap-1.5 text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>Font size<InfoTip text="Adjusts text and layout scale across the workspace" /></h3>
            <Segmented label="Font size" value={draft?.fontSize} onChange={(fontSize) => updateDraft({ fontSize })}
              options={[{ id: 'small', label: 'Small', title: 'Compact text' }, { id: 'medium', label: 'Medium', title: 'Default' }, { id: 'large', label: 'Large', title: 'Larger text' }]} />
          </div>

          <div>
            <div className="flex items-center justify-between gap-4 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Compact mode<InfoTip text="Reduces spacing for denser information display" /></span>
              <Toggle checked={draft?.compact ?? false} onChange={(compact) => updateDraft({ compact })} disabled={!draft} label="Compact mode" />
            </div>
            <div className="flex items-center justify-between gap-4 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Higher contrast<InfoTip text="Readability: stronger text and borders throughout the workspace." /></span>
              <Toggle checked={draft?.contrast ?? false} onChange={(contrast) => updateDraft({ contrast })} disabled={!draft} label="Higher contrast" />
            </div>
            <div className="flex items-center justify-between gap-4 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Reduce motion<InfoTip text="Minimise sliding and decorative animation. Your device preference is also respected." /></span>
              <Toggle checked={draft?.reduceMotion ?? false} onChange={(reduceMotion) => updateDraft({ reduceMotion })} disabled={!draft} label="Reduce motion" />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-4 border-t py-3" style={{ borderColor: 'var(--border-subtle)' }}>
              <span className="flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Sidebar spacing<InfoTip text="Adjust navigation independently of content density." /></span>
              <Segmented label="Sidebar spacing" value={draft?.sidebarDensity} onChange={(sidebarDensity) => updateDraft({ sidebarDensity })}
                options={[{ id: 'comfortable', label: 'Comfortable' }, { id: 'compact', label: 'Compact' }]} />
            </div>
          </div>

          {/* Buttons always stay here; the bottom pop-up only reminds for 5 seconds. */}
          <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4" style={{ borderColor: 'var(--border-subtle)' }}>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={resetToDefaults} className={btnText}>Reset to defaults</button>
              <button type="button" disabled={!dirty} onClick={discard} className={btnOutline}>Cancel</button>
              <button type="button" onClick={applyDraft} disabled={!dirty} className={btnPrimary}>Apply changes</button>
            </div>
          </div>
        </div>
      </SettingsBox>
      <UnsavedPopup active={dirty} changeKey={JSON.stringify(draft)} message="Unsaved display changes"
        actions={<>
          <button type="button" onClick={discard} className={cn(btnOutline, btnSmall, '!border-white !bg-transparent !text-white hover:!bg-white/10')}>Cancel</button>
          <button type="button" onClick={applyDraft} className={cn(btnPrimary, btnSmall, '!bg-white !text-[var(--apex-ink,#0A1B42)] hover:!bg-[var(--apex-wash,#F0F7FF)]')}>Apply changes</button>
        </>} />
      </>}

      {/* Admin: Company Defaults */}
      {/* Only held the organization accent, so it is hidden with the accent picker (10 Dec). */}
      {mode === 'company' && isAdmin && ACCENT_PICKER_ENABLED && (
        <SettingsBox title="Organization theme" tip="Set the starting theme for new accounts. Existing people keep their personal choice."
          right={<button
            type="button"
            disabled={savingDefaults}
            onClick={async () => {
              setSavingDefaults(true);
              try {
                await settingsApi.updateCompany({ defaultTheme: companyTheme, defaultAccent: companyAccent });
                setCompanyDefaults(companyTheme, companyAccent);
                toast.success('Organization theme saved');
              } catch (err: any) {
                toast.error(err?.message || 'Failed to save company defaults');
              } finally {
                setSavingDefaults(false);
              }
            }}
            className={cn(btnPrimary, btnSmall)}
          >
            {savingDefaults ? 'Saving…' : 'Save organization theme'}
          </button>}>
          <div className="space-y-4">
            {/* No theme cards here any more (owner, 8 Dec 2026): Dark is gone and everyone starts on
                TechnoEdge Green, so only the organization accent is set here. */}
            <div>
              <p className="mb-2 text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>Organization accent</p>
              <div className="flex flex-wrap items-center gap-3">
                {ACCENTS.map((a) => (
                  <button key={a.id} type="button" aria-label={`${a.name} organization accent`} aria-pressed={companyAccent === a.id} onClick={() => setCompanyAccentState(a.id as AccentId)} title={a.name}
                    className="transition-transform hover:scale-110" style={{ width: 32, height: 32, borderRadius: '50%', backgroundColor: a.color,
                      boxShadow: companyAccent === a.id ? `0 0 0 2px var(--surface-card), 0 0 0 4px ${a.color}` : 'none' }} />
                ))}
              </div>
            </div>
          </div>
        </SettingsBox>
      )}
    </div>
  );
}

/**
 * Theme choice card with its own small workspace preview (side menu, greeting,
 * two tiles, a ticket row and a button). The selected card's button uses the
 * accent being previewed.
 */
function ThemeCard({ name, desc, kind, selected, disabled = false, onSelect, accentName, ariaLabel }: {
  ariaLabel?: string; name: string; desc: string; kind: 'light' | 'dark' | 'split' | 'green' | 'lime'; selected: boolean; disabled?: boolean; onSelect: () => void; accentName?: string;
}) {
  const pane = (dark: boolean, green = false) => {
    const c = dark
      ? { bg: '#050505', side: '#0d0d0f', card: '#141416', line: '#26262b', text: '#fafafa', sub: '#a1a1aa', accent: kind === 'lime' ? '#A6F000' : 'var(--accent)' }
      : green
      ? { bg: '#F8FCFA', side: '#000000', card: '#FFFFFF', line: '#E4EAE6', text: '#0C0F0E', sub: '#565E5A', accent: '#0B7A58' }
      : { bg: '#F0F7FF', side: '#0A1B42', card: '#FFFFFF', line: '#E3E7EE', text: '#0A1B42', sub: '#646C7C', accent: 'var(--accent)' };
    return (
      <div className="flex min-w-0 flex-1" style={{ backgroundColor: c.bg }}>
        <div className="flex w-8 shrink-0 flex-col gap-1.5 px-1.5 py-2" style={{ backgroundColor: c.side }}>
          <span className="h-1.5 rounded-full bg-white" /><span className="h-1.5 rounded-full bg-white/35" /><span className="h-1.5 rounded-full bg-white/35" /><span className="h-1.5 rounded-full bg-white/35" />
        </div>
        <div className="min-w-0 flex-1 space-y-1.5 p-2">
          <p className="truncate text-[10px] font-bold" style={{ color: c.text }}>Good morning, Alex</p>
          <div className="flex gap-1.5">
            <span className="flex-1 truncate rounded-[6px] border px-1.5 py-1 text-[10px] font-bold" style={{ backgroundColor: c.card, borderColor: c.line, color: c.text }}>12</span>
            <span className="flex-1 truncate rounded-[6px] border px-1.5 py-1 text-[10px] font-semibold" style={{ backgroundColor: c.card, borderColor: c.line, color: c.sub }}>Available</span>
          </div>
          <span className="flex items-center justify-between gap-1 rounded-[6px] border px-1.5 py-1 text-[10px]" style={{ backgroundColor: c.card, borderColor: c.line, color: c.text }}>
            <span className="truncate">Website update</span><span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: c.accent }} />
          </span>
          <span className="block h-4 w-14 rounded-[5px]" style={{ backgroundColor: c.accent }} />
        </div>
      </div>
    );
  };
  return (
    <button type="button" aria-pressed={selected} disabled={disabled} onClick={onSelect}
      aria-label={ariaLabel ?? `${name} theme${selected && accentName ? `, ${accentName} accent` : ''}`}
      className="relative rounded-[14px] border p-3 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
      style={{ borderColor: selected ? 'var(--accent)' : 'var(--border-primary)', boxShadow: selected ? '0 0 0 1px var(--accent)' : undefined, backgroundColor: 'var(--surface-card)' }}>
      <div className="flex h-[132px] overflow-hidden rounded-[12px] border" style={{ borderColor: 'var(--border-primary)' }}>
        {kind === 'split' ? <>{pane(false)}{pane(true)}</> : pane(kind === 'dark' || kind === 'lime', kind === 'green')}
      </div>
      <span className="mt-3 flex items-center justify-between gap-2">
        <span className="text-[16px] font-bold" style={{ color: 'var(--text-primary)' }}>{name}</span>
        {selected && <Check size={18} strokeWidth={2.2} style={{ color: 'var(--accent)' }} aria-hidden="true" />}
      </span>
      <span className="mt-0.5 block text-[12px]" style={{ color: 'var(--text-secondary)' }}>{desc}</span>
    </button>
  );
}


// ROOT — left sidebar layout
// ─────────────────────────────────────────────────────────────────────────────
type SectionId =
  | 'profile' | 'appearance' | 'notifications' | 'security' | 'team'
  | 'my-policies' | 'policy-admin' | 'attendance-rules' | 'company' | 'ticket-classification' | 'hierarchy' | 'compliance' | 'activity-log' | 'feature-switches';

type SettingsNavItem = { id: SectionId; label: string; icon: React.ReactNode; keywords: string };
type SettingsNavGroup = { label: string; items: SettingsNavItem[] };

export function SettingsCenter() {
  const { user } = useAuthStore();
  const roleName    = (user?.role as any)?.name ?? user?.role ?? '';
  const isAdmin     = ['ADMIN', 'SUPER_ADMIN'].includes(roleName);
  const isPolicyEditor = isAdmin || (user as any)?.isHR === true;
  const isLead = ['MANAGER', 'TEAM_LEAD', 'ADMIN', 'SUPER_ADMIN'].includes(roleName);
  // Activity log moved here from the side menu (owner, 2026-11-26) — same people as before:
  // Admin / Super Admin and Manager under Organization, Team Lead under Team.
  const canSeeActivity = isLead;
  const activityItem: SettingsNavItem = { id: 'activity-log', label: 'Activity log', icon: <Activity size={16} />, keywords: 'activity audit log events history export record' };
  const [active, setActive] = useState<SectionId>('profile');
  const accountItems: SettingsNavItem[] = [
    { id: 'profile', label: 'Profile', icon: <User size={16} />, keywords: 'photo avatar display name email bio department' },
    { id: 'appearance', label: 'Display & theme', icon: <Palette size={16} />, keywords: 'display theme appearance accent colour color font compact welcome screen' },
    { id: 'notifications', label: 'Notifications', icon: <Bell size={16} />, keywords: 'popup push ticket leave quiet hours' },
    { id: 'security', label: 'Security', icon: <Shield size={16} />, keywords: 'password sign in account session' },
    { id: 'my-policies', label: 'My policies', icon: <BookOpenCheck size={16} />, keywords: 'policy handbook leave attendance conduct security acknowledgement' },
  ];
  const teamItems: SettingsNavItem[] = isLead ? [
    { id: 'team', label: 'Operations', icon: <UsersRound size={16} />, keywords: 'assignment approvals capacity escalation delivery rules' },
    ...(roleName === 'TEAM_LEAD' ? [activityItem] : []),
  ] : [];
  const organizationItems: SettingsNavItem[] = isAdmin ? [
    { id: 'company', label: 'Profile', icon: <Building2 size={16} />, keywords: 'company organization name email timezone branding theme accent' },
    { id: 'ticket-classification', label: 'Ticket classification', icon: <Tags size={16} />, keywords: 'ticket types subtypes departments request categories taxonomy' },
    { id: 'hierarchy', label: 'Hierarchy', icon: <Network size={16} />, keywords: 'organization chart reporting manager team lead department structure roles hierarchy' },
    { id: 'compliance', label: 'Compliance', icon: <Shield size={16} />, keywords: 'retention record legal hold delete rollout switch transfer resignation payroll acknowledgement' },
    activityItem,
    ...(roleName === 'SUPER_ADMIN' && SHOW_SWITCH_CONTROLS_IN_SETTINGS ? [{ id: 'feature-switches' as const, label: 'Feature switches', icon: <ToggleRight size={16} />, keywords: 'feature switch flag rollout hr management people attendance assets my assets' }] : []),
  ] : roleName === 'MANAGER' ? [activityItem] : [];
  // The profile pop-up opens one group at a time (owner, 14 Dec 2026): General, Team or Organization settings.
  // The page's side box lists only that group's settings; Profile, and a group with one setting, need none.
  const itemById = (id: SectionId) => [...accountItems, ...teamItems, ...organizationItems].find((item) => item.id === id);
  const listed = (ids: SectionId[]) => ids.map(itemById).filter((item): item is SettingsNavItem => !!item);
  const policiesItem: SettingsNavItem = { id: 'policy-admin', label: 'Policies', icon: <BookOpenCheck size={16} />, keywords: 'policy administration publish' };
  const rulesItem: SettingsNavItem = { id: 'attendance-rules', label: 'Attendance rules', icon: <CalendarCheck size={16} />, keywords: 'attendance leave rules late half day cut salary casual emergency intern recalculate' };
  const companyItem = itemById('company');
  const featureSwitchesItem: SettingsNavItem = { id: 'feature-switches', label: 'Feature switches', icon: <ToggleRight size={16} />, keywords: 'feature switch flag rollout hr management people attendance assets my assets' };
  const pageGroups: SettingsNavGroup[] = [
    { label: 'General settings', items: [...listed(['security', 'appearance', 'notifications', 'my-policies']), ...(isPolicyEditor && !isAdmin ? [rulesItem] : [])] },
    ...(isLead ? [{ label: 'Team settings', items: listed(['team']) }] : []),
    ...(isAdmin ? [{ label: 'Organization settings', items: [
      ...(companyItem ? [{ ...companyItem, label: 'Company profile' }] : []),
      ...(isPolicyEditor ? [policiesItem, rulesItem] : []),
      ...listed(['compliance', 'hierarchy', 'ticket-classification']),
      // Feature switches back in the menu, Super Admin only (owner, 16 Dec 2026).
      ...(roleName === 'SUPER_ADMIN' ? [featureSwitchesItem] : []),
    ] }] : []),
  ];
  // Follows ?tab= also while Settings is open (the profile menu links to its tabs).
  const tabParam = useSearchParams()?.get('tab') ?? '';
  useEffect(() => {
    const raw = tabParam;
    const mapped = raw === 'task-types' ? 'ticket-classification' : ['leave-policy', 'leave', 'workday', 'sla', 'policies'].includes(raw) ? 'my-policies' : raw;
    const resolved = (mapped === 'preferences' ? 'notifications' : mapped) as SectionId;
    // Not in any menu, but opened by its address: Policy administration (policy editors) and
    // Feature switches (Super Admin only: /settings?tab=feature-switches, owner, 14 Dec 2026).
    const allowedItems = [...accountItems, ...teamItems, ...organizationItems, ...(isPolicyEditor ? [{ id: 'policy-admin' as const }, { id: 'attendance-rules' as const }] : []), ...(roleName === 'SUPER_ADMIN' ? [{ id: 'feature-switches' as const }] : [])];
    const allowed = allowedItems.map((item) => item.id);
    setActive(allowed.includes(resolved) ? resolved : 'profile');
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roleName, isPolicyEditor, tabParam]);

  const leaveHierarchy = () => {
    setActive('company');
    window.history.replaceState(null, '', '/settings?tab=company');
  };

  if (active === 'hierarchy' && isAdmin) {
    // Full-width workspace, as today; the page title and Edit structure live in the section.
    return <div className="w-full max-w-none space-y-3 px-2 pb-8 sm:px-4">
      <BackButton to="Organization settings" onClick={leaveHierarchy} />
      <OrganizationHierarchySection />
    </div>;
  }

  // Policies opened from My policies by HR who are not admins stays in General settings, under My policies.
  const pageGroup = pageGroups.find((group) => group.items.some((item) => item.id === active)) ?? (active === 'policy-admin' ? pageGroups[0] : undefined);
  const markedId = pageGroup && !pageGroup.items.some((item) => item.id === active) ? 'my-policies' : active;
  const showBox = !!pageGroup && pageGroup.items.length > 1;

  return (
    <div className="space-y-6">
      {showBox && <header><h1 className="apex-page-title !text-[28px] !normal-case !tracking-normal">{pageGroup.label}</h1></header>}
      <div className="flex flex-col gap-5 lg:flex-row lg:gap-6">
        {showBox && (
          <nav aria-label={pageGroup.label} className="h-fit w-full space-y-1 rounded-[20px] border border-[var(--border-primary)] bg-[var(--surface-card)] p-3 lg:sticky lg:top-6 lg:w-[200px] lg:flex-shrink-0">
            {pageGroup.items.map((item) => <button key={item.id} type="button" onClick={() => {
              setActive(item.id);
              window.history.replaceState(null, '', `/settings?tab=${item.id}`);
            }} aria-current={markedId === item.id ? 'page' : undefined}
              className="flex h-9 w-full items-center gap-2.5 whitespace-nowrap rounded-[12px] px-3 text-left text-[14px] transition-colors hover:bg-[var(--bg-tertiary)]"
              style={{ backgroundColor: markedId === item.id ? 'var(--accent-subtle)' : undefined, color: markedId === item.id ? 'var(--accent)' : 'var(--text-secondary)', fontWeight: markedId === item.id ? 700 : 400 }}>
              {item.icon}<span>{item.label}</span>
            </button>)}
          </nav>
        )}
        <main className="min-w-0 flex-1" id="settings-content">
          {/* Every note lives here, under the profile (owner, 10 Dec 2026); Quick access shows the newest five. */}
          {active === 'profile' && <ProfileSection user={user} aside={<ProfileNotes />} />}
          {active === 'appearance' && <AppearanceSettings mode="personal" />}
          {active === 'notifications' && <NotificationsSection isManager={isLead} />}
          {active === 'security' && <SecuritySection user={user} />}
          {active === 'my-policies' && <MyPoliciesSection canManagePolicies={isPolicyEditor} onManagePolicies={() => { setActive('policy-admin'); window.history.replaceState(null, '', '/settings?tab=policy-admin'); }} />}
          {active === 'policy-admin' && isPolicyEditor && <PolicyAdministrationSection onBack={() => { setActive('my-policies'); window.history.replaceState(null, '', '/settings?tab=my-policies'); }} />}
          {active === 'attendance-rules' && isPolicyEditor && <AttendanceRulesSettings />}
          {active === 'team' && isLead && <TeamLeadershipSection />}
          {active === 'company' && isAdmin && <div className="space-y-4"><CompanySection /><AppearanceSettings mode="company" /></div>}
          {active === 'ticket-classification' && isAdmin && <TaskTypesSettings />}
          {active === 'hierarchy' && isAdmin && <OrganizationHierarchySection />}
          {active === 'activity-log' && canSeeActivity && <ActivityLogScreen />}
          {active === 'feature-switches' && roleName === 'SUPER_ADMIN' && <FeatureSwitchesSettings />}
          {active === 'compliance' && isAdmin && <ComplianceSettings me={user ? { id: user.id } : undefined} isSuperAdmin={roleName === 'SUPER_ADMIN'} />}
        </main>
      </div>
    </div>
  );
}
