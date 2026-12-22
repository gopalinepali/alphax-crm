import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import type { Stage, Tier } from '../lib/types';

export interface LeadFilters {
  search: string;
  stage: Stage[];
  tier: Tier[];
  assignedToId: string;
  campaignId: string;
  minScore: string;
  hasWebsite: '' | 'true' | 'false';
  sort: 'score' | 'createdAt' | 'name' | 'rating' | 'reviewCount' | 'updatedAt';
  order: 'asc' | 'desc';
  page: number;
  pageSize: number;
}

const initial: LeadFilters = {
  search: '',
  stage: [],
  tier: [],
  assignedToId: '',
  campaignId: '',
  minScore: '',
  hasWebsite: '',
  sort: 'score',
  order: 'desc',
  page: 1,
  pageSize: 25,
};

interface State extends LeadFilters {
  set: (patch: Partial<LeadFilters>) => void;
  reset: () => void;
}

/** Lead list filters live in a store so they survive navigating to a lead and back. */
export const useLeadFilters = create<State>()(
  persist(
    (set) => ({
      ...initial,
      // Any filter change other than paging resets to page 1.
      set: (patch) => set((s) => ({ ...s, ...patch, page: patch.page ?? 1 })),
      reset: () => set(initial),
    }),
    { name: 'alphax-lead-filters' },
  ),
);
