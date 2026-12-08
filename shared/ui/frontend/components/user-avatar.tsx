'use client';

interface UserAvatarProps {
  name: string;
  avatar?: string;   // hex color string like "#8b5cf6"
  photoUrl?: string; // actual photo URL
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

// The colour every account gets until its owner picks one (backend default). In the green theme it
// shows as the theme's green; in blue it stays blue (owner, 8 Dec 2026). A colour the person picked is kept.
export const DEFAULT_AVATAR_COLOR = '#3b82f6';
export function isDefaultAvatarColor(avatar?: string | null) {
  return !avatar || avatar.toLowerCase() === DEFAULT_AVATAR_COLOR;
}
export function avatarBackground(avatar?: string | null) {
  return isDefaultAvatarColor(avatar) ? `var(--apex-brand, ${avatar || '#6366f1'})` : avatar!;
}

export function UserAvatar({ name, avatar, photoUrl, size = 'md', className = '' }: UserAvatarProps) {
  const sizes = { sm: 'w-7 h-7 text-xs', md: 'w-9 h-9 text-sm', lg: 'w-14 h-14 text-xl' };
  const initials = name?.split(' ').map((n) => n[0]).join('').toUpperCase().slice(0, 2) || '?';

  if (photoUrl) {
    return (
      <img
        src={photoUrl}
        alt={name}
        className={`${sizes[size]} rounded-full object-cover flex-shrink-0 ${className}`}
      />
    );
  }
  return (
    <div
      className={`${sizes[size]} rounded-full flex items-center justify-center font-semibold text-white flex-shrink-0 ${className}`}
      style={{ backgroundColor: avatarBackground(avatar) }}
    >
      {initials}
    </div>
  );
}
