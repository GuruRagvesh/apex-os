import { create } from 'zustand';
import { persist } from 'zustand/middleware';

interface User {
  id: string;
  email: string;
  name: string;
  avatar?: string;
  photoUrl?: string;
  bio?: string;
  /** The raw stored designation (compatibility). */
  designation?: string | null;
  /** The Apex-resolved, trimmed position from the server (`resolveApexPosition`); null when the person has none. */
  position?: string | null;
  mustChangePassword?: boolean;
  role: { id: string; name: string; level: number };
  department?: { id: string; name: string; color: string };
}

interface AuthState {
  user:             User | null;
  token:            string | null;
  isAuthenticated:  boolean;
  hasHydrated:      boolean;
  setAuth:          (user: User, token: string) => void;
  logout:           () => void;
  updateUser:       (user: Partial<User>) => void;
  setHasHydrated:   (v: boolean) => void;
}

/**
 * The only user fields kept in the browser (localStorage `apex-auth`). Mirrors
 * the server's safe list (backend auth-user.ts). Anything else a response or an
 * older saved copy carries (pay, bank, ID numbers, personal details) is dropped.
 */
export const SAFE_USER_KEYS = [
  'id', 'email', 'name', 'avatar', 'photoUrl', 'bio', 'designation', 'position', 'mustChangePassword', 'isActive',
  'roleId', 'departmentId', 'employeeId', 'reportingManager', 'currentStatus', 'role', 'department',
] as const;

export function safeUser<T extends object | null | undefined>(user: T): T {
  if (!user) return user;
  const src = user as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SAFE_USER_KEYS) if (k in src) out[k] = src[k];
  const role = src.role as { id?: unknown; name?: unknown; level?: unknown } | null | undefined;
  if (role) out.role = { id: role.id, name: role.name, level: role.level };
  const dept = src.department as { id?: unknown; name?: unknown; color?: unknown } | null | undefined;
  if (dept) out.department = { id: dept.id, name: dept.name, color: dept.color };
  return out as T;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user:            null,
      token:           null,
      isAuthenticated: false,
      hasHydrated:     false,

      setAuth: (user, token) => {
        localStorage.setItem('apex_token', token);
        set({ user: safeUser(user), token, isAuthenticated: true });
      },

      logout: () => {
        // Stop this browser from receiving private notifications after logout.
        // The backend will retire the now-invalid endpoint after its next 410.
        if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
          void navigator.serviceWorker.getRegistration('/').then(async (registration) => {
            const subscription = await registration?.pushManager.getSubscription();
            await subscription?.unsubscribe();
          }).catch(() => undefined);
        }
        localStorage.removeItem('apex_token');
        localStorage.removeItem('apexMode');
        set({ user: null, token: null, isAuthenticated: false });
      },

      updateUser: (updates) =>
        set((state) => ({ user: state.user ? safeUser({ ...state.user, ...updates }) : null })),

      setHasHydrated: (v) => set({ hasHydrated: v }),
    }),
    {
      name: 'apex-auth',
      // v1: copies saved before the safe field list held the whole user row.
      version: 1,
      migrate: (persisted) => {
        const p = (persisted ?? {}) as { user?: User | null; token?: string | null; isAuthenticated?: boolean };
        return { ...p, user: safeUser(p.user ?? null) } as unknown as AuthState;
      },
      partialize: (state) => ({
        user:            state.user,
        token:           state.token,
        isAuthenticated: state.isAuthenticated,
      }),
      onRehydrateStorage: () => (state) => {
        state?.setHasHydrated(true);
      },
    },
  ),
);
