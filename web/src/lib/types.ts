export type Role = 'ADMIN' | 'MANAGER' | 'SALES_REP';
export type Stage = 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'PROPOSAL' | 'WON' | 'LOST';
export type Tier = 'HOT' | 'WARM' | 'COLD';
export type ScoreStatus = 'PENDING' | 'SCORING' | 'SCORED' | 'FAILED';
export type CampaignStatus = 'PENDING' | 'DISCOVERING' | 'SCORING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';

export const STAGES: Stage[] = ['NEW', 'CONTACTED', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'];

export interface Me {
  id: string;
  email: string;
  name: string;
  role: Role;
  organization: { id: string; name: string; slug: string };
}

export interface UserRow {
  id: string;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  createdAt: string;
  _count?: { assignedLeads: number };
}

export interface LeadRow {
  id: string;
  name: string;
  category: string | null;
  city: string | null;
  address: string | null;
  phone: string | null;
  website: string | null;
  rating: number | null;
  reviewCount: number | null;
  stage: Stage;
  score: number | null;
  scoreTier: Tier | null;
  scoreStatus: ScoreStatus;
  scoredIcpVersion: number | null;
  campaignId: string | null;
  createdAt: string;
  updatedAt: string;
  assignedTo: { id: string; name: string } | null;
  campaign: { id: string; name: string } | null;
}

export interface ScoreFactor {
  factor: string;
  impact: 'positive' | 'negative' | 'neutral';
  detail: string;
}

export interface Activity {
  id: string;
  type: string;
  message: string;
  createdAt: string;
  actor?: { id: string; name: string } | null;
  lead?: { id: string; name: string } | null;
}

export interface Note {
  id: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string } | null;
}

export interface LeadDetail extends LeadRow {
  description: string | null;
  businessStatus: string | null;
  scoreReasoning: string | null;
  scoreFactors: ScoreFactor[] | null;
  scoreProvider: string | null;
  scoredAt: string | null;
  source: string;
  latitude: number | null;
  longitude: number | null;
  notes: Note[];
  activities: Activity[];
  icpVersion: number;
}

export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  icpVersion: number;
}

export interface Campaign {
  id: string;
  name: string;
  category: string;
  keywords: string[];
  location: string;
  maxResults: number;
  status: CampaignStatus;
  totalFound: number;
  newLeads: number;
  duplicates: number;
  error: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  createdBy: { id: string; name: string } | null;
  scoring: { scored: number; pending: number; failed: number };
  activities?: Activity[];
}

export interface Icp {
  description: string;
  targetCategories: string[];
  targetLocations: string[];
  keywords: string[];
  excludedKeywords: string[];
  minRating: number | null;
  minReviews: number | null;
  requireWebsite: boolean;
  version: number;
  updatedAt: string;
  leadStats?: { total: number; pendingReevaluation: number };
}

export interface Dashboard {
  totals: { leads: number; hotLeads: number; averageScore: number | null; winRate: number | null; activeCampaigns: number; campaigns: number; staleLeads: number };
  stages: { stage: Stage; count: number }[];
  tiers: { tier: Tier; count: number }[];
  unscored: number;
  leadsPerDay: { date: string; count: number }[];
  recentCampaigns: Pick<Campaign, 'id' | 'name' | 'status' | 'totalFound' | 'newLeads' | 'duplicates' | 'createdAt'>[];
  topLeads: { id: string; name: string; city: string | null; score: number; scoreTier: Tier; stage: Stage }[];
  recentActivity: Activity[];
}
