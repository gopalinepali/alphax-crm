import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Me, Role } from '../lib/types';

interface AuthState {
  token: string | null;
  me: Me | null;
  setToken: (token: string) => void;
  setMe: (me: Me) => void;
  logout: () => void;
}

export const useAuth = create<AuthState>()(
  persist(
    (set) => ({
      token: null,
      me: null,
      setToken: (token) => set({ token }),
      setMe: (me) => set({ me }),
      logout: () => set({ token: null, me: null }),
    }),
    { name: 'alphax-auth', partialize: (s) => ({ token: s.token }) },
  ),
);

export const can = {
  manage: (role?: Role) => role === 'ADMIN' || role === 'MANAGER',
  admin: (role?: Role) => role === 'ADMIN',
};
