import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Contact, Globe, RefreshCw, Search, Star, X } from 'lucide-react';
import { api } from '../lib/api';
import { useDebounced, useFetch, timeAgo } from '../lib/hooks';
import { STAGES, type Campaign, type LeadRow, type Paged, type Stage, type Tier, type UserRow } from '../lib/types';
import { EmptyState, ErrorBox, PageHeader, ScoreBadge, Spinner, StageBadge, cx, stageLabel } from '../components/ui';
import { useLeadFilters, type LeadFilters } from '../store/leadFilters';
import { can, useAuth } from '../store/auth';
import { toast } from '../store/toast';

function Chip<T extends string>({ value, active, onToggle, label }: { value: T; active: boolean; onToggle: (v: T) => void; label: string }) {
  return (
    <button
      onClick={() => onToggle(value)}
      className={cx('rounded-full border px-2.5 py-1 text-xs font-medium transition', active ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300')}
    >
      {label}
    </button>
  );
}

const toggle = <T,>(arr: T[], v: T) => (arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]);

export function LeadsPage() {
  const me = useAuth((s) => s.me);
  const f = useLeadFilters();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [searchText, setSearchText] = useState(f.search);
  const search = useDebounced(searchText, 300);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Deep link support: /leads?campaignId=...
  useEffect(() => {
    const cid = params.get('campaignId');
    if (cid) {
      f.set({ campaignId: cid });
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    if (search !== f.search) f.set({ search });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const query = { search: f.search, stage: f.stage, tier: f.tier, assignedToId: f.assignedToId, campaignId: f.campaignId, minScore: f.minScore, hasWebsite: f.hasWebsite, sort: f.sort, order: f.order, page: f.page, pageSize: f.pageSize };
  const { data, error, loading, reload } = useFetch(() => api.get<Paged<LeadRow>>('/leads', query), [JSON.stringify(query)], { pollMs: 8000 });
  const users = useFetch(() => api.get<UserRow[]>('/users'), []);
  const campaigns = useFetch(() => api.get<Campaign[]>('/campaigns'), []);

  useEffect(() => setSelected(new Set()), [JSON.stringify(query)]); // eslint-disable-line react-hooks/exhaustive-deps

  const sortBy = (col: LeadFilters['sort']) => f.set({ sort: col, order: f.sort === col && f.order === 'desc' ? 'asc' : 'desc' });
  const SortIcon = ({ col }: { col: LeadFilters['sort'] }) => (f.sort === col ? (f.order === 'desc' ? <ArrowDown className="h-3 w-3" /> : <ArrowUp className="h-3 w-3" />) : null);
  const activeFilters = f.stage.length + f.tier.length + (f.assignedToId ? 1 : 0) + (f.campaignId ? 1 : 0) + (f.minScore ? 1 : 0) + (f.hasWebsite ? 1 : 0) + (f.search ? 1 : 0);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const allOnPage = data?.items.length ? data.items.every((l) => selected.has(l.id)) : false;

  async function bulk(patch: { stage?: Stage; assignedToId?: string | null }) {
    try {
      const r = await api.post<{ updated: number }>('/leads/bulk', { ids: [...selected], ...patch });
      toast.success(`Updated ${r.updated} leads`);
      setSelected(new Set());
      void reload(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title="Leads"
        subtitle={data ? `${data.total.toLocaleString()} leads${activeFilters ? ' match your filters' : ''}` : ' '}
        actions={
          can.manage(me?.role) && (
            <button
              className="btn-secondary"
              onClick={async () => {
                await api.post('/leads/rescore-all');
                toast.info('Re-evaluating stale leads in the background');
              }}
            >
              <RefreshCw className="h-4 w-4" /> Re-evaluate stale
            </button>
          )
        }
      />

      <div className="card mb-4 space-y-3 p-4">
        <div className="flex flex-wrap gap-3">
          <div className="relative min-w-[14rem] flex-1">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
            <input className="input pl-9" placeholder="Search name, category, city, phone, domain…" value={searchText} onChange={(e) => setSearchText(e.target.value)} />
          </div>
          <select className="input w-auto" value={f.assignedToId} onChange={(e) => f.set({ assignedToId: e.target.value })}>
            <option value="">Anyone</option>
            <option value="me">Assigned to me</option>
            <option value="unassigned">Unassigned</option>
            {users.data?.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <select className="input w-auto max-w-[14rem]" value={f.campaignId} onChange={(e) => f.set({ campaignId: e.target.value })}>
            <option value="">All campaigns</option>
            {campaigns.data?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <select className="input w-auto" value={f.minScore} onChange={(e) => f.set({ minScore: e.target.value })}>
            <option value="">Any score</option>
            <option value="70">Score ≥ 70</option>
            <option value="50">Score ≥ 50</option>
            <option value="30">Score ≥ 30</option>
          </select>
          <select className="input w-auto" value={f.hasWebsite} onChange={(e) => f.set({ hasWebsite: e.target.value as LeadFilters['hasWebsite'] })}>
            <option value="">Website: any</option>
            <option value="true">Has website</option>
            <option value="false">No website</option>
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium text-slate-500">Tier</span>
          {(['HOT', 'WARM', 'COLD'] as Tier[]).map((t) => <Chip key={t} value={t} label={t.charAt(0) + t.slice(1).toLowerCase()} active={f.tier.includes(t)} onToggle={(v) => f.set({ tier: toggle(f.tier, v) })} />)}
          <span className="ml-3 text-xs font-medium text-slate-500">Stage</span>
          {STAGES.map((s) => <Chip key={s} value={s} label={stageLabel(s)} active={f.stage.includes(s)} onToggle={(v) => f.set({ stage: toggle(f.stage, v) })} />)}
          {activeFilters > 0 && (
            <button className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-700" onClick={() => { f.reset(); setSearchText(''); }}>
              <X className="h-3 w-3" /> Clear filters
            </button>
          )}
        </div>
      </div>

      {selected.size > 0 && can.manage(me?.role) && (
        <div className="card mb-4 flex flex-wrap items-center gap-3 border-brand-200 bg-brand-50 px-4 py-2.5 text-sm">
          <span className="font-medium text-brand-900">{selected.size} selected</span>
          <select className="input w-auto py-1.5" value="" onChange={(e) => e.target.value && bulk({ stage: e.target.value as Stage })}>
            <option value="">Move to stage…</option>
            {STAGES.map((s) => <option key={s} value={s}>{stageLabel(s)}</option>)}
          </select>
          <select className="input w-auto py-1.5" value="" onChange={(e) => e.target.value && bulk({ assignedToId: e.target.value === 'none' ? null : e.target.value })}>
            <option value="">Assign to…</option>
            <option value="none">Unassign</option>
            {users.data?.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
          </select>
          <button className="btn-ghost ml-auto py-1" onClick={() => setSelected(new Set())}>Cancel</button>
        </div>
      )}

      {error && <ErrorBox message={error} onRetry={() => reload()} />}

      <div className="card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="min-w-full divide-y divide-slate-200">
            <thead className="bg-slate-50">
              <tr>
                {can.manage(me?.role) && (
                  <th className="w-10 px-4">
                    <input type="checkbox" className="rounded border-slate-300" checked={allOnPage} onChange={() => setSelected(allOnPage ? new Set() : new Set(data?.items.map((l) => l.id)))} />
                  </th>
                )}
                <th className="th cursor-pointer" onClick={() => sortBy('name')}><span className="inline-flex items-center gap-1">Business <SortIcon col="name" /></span></th>
                <th className="th cursor-pointer" onClick={() => sortBy('score')}><span className="inline-flex items-center gap-1">AI score <SortIcon col="score" /></span></th>
                <th className="th">Stage</th>
                <th className="th cursor-pointer" onClick={() => sortBy('rating')}><span className="inline-flex items-center gap-1">Rating <SortIcon col="rating" /></span></th>
                <th className="th">Owner</th>
                <th className="th cursor-pointer" onClick={() => sortBy('createdAt')}><span className="inline-flex items-center gap-1">Added <SortIcon col="createdAt" /></span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 bg-white">
              {data?.items.map((l) => (
                <tr key={l.id} className="cursor-pointer hover:bg-slate-50" onClick={() => navigate(`/leads/${l.id}`)}>
                  {can.manage(me?.role) && (
                    <td className="px-4" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" className="rounded border-slate-300" checked={selected.has(l.id)} onChange={() => setSelected((s) => { const n = new Set(s); if (n.has(l.id)) n.delete(l.id); else n.add(l.id); return n; })} />
                    </td>
                  )}
                  <td className="td">
                    <Link to={`/leads/${l.id}`} className="font-medium text-slate-900 hover:text-brand-700" onClick={(e) => e.stopPropagation()}>{l.name}</Link>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span>{[l.category, l.city].filter(Boolean).join(' · ')}</span>
                      {l.website && <Globe className="h-3 w-3" />}
                    </div>
                  </td>
                  <td className="td"><ScoreBadge score={l.score} tier={l.scoreTier} status={l.scoreStatus} stale={l.scoredIcpVersion != null && l.scoredIcpVersion < data.icpVersion} /></td>
                  <td className="td"><StageBadge stage={l.stage} /></td>
                  <td className="td text-slate-600">{l.rating != null ? <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />{l.rating} <span className="text-slate-400">({l.reviewCount})</span></span> : '—'}</td>
                  <td className="td text-slate-600">{l.assignedTo?.name ?? <span className="text-slate-400">Unassigned</span>}</td>
                  <td className="td text-slate-500">{timeAgo(l.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {loading && !data && <div className="flex justify-center p-10"><Spinner /></div>}
        {data && data.items.length === 0 && (
          <EmptyState
            icon={<Contact className="h-6 w-6" />}
            title={activeFilters ? 'No leads match these filters' : 'No leads yet'}
            body={activeFilters ? 'Try removing a filter.' : 'Run a discovery campaign to find businesses that match your ideal customer.'}
            action={!activeFilters && <Link to="/campaigns" className="btn-primary">Start a campaign</Link>}
          />
        )}
        {data && data.total > 0 && (
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-sm">
            <span className="text-slate-500">Page {data.page} of {pages}</span>
            <div className="flex items-center gap-2">
              <select className="input w-auto py-1" value={f.pageSize} onChange={(e) => f.set({ pageSize: Number(e.target.value) })}>
                {[25, 50, 100].map((n) => <option key={n} value={n}>{n} / page</option>)}
              </select>
              <button className="btn-secondary px-2 py-1" disabled={f.page <= 1} onClick={() => f.set({ page: f.page - 1 })}><ChevronLeft className="h-4 w-4" /></button>
              <button className="btn-secondary px-2 py-1" disabled={f.page >= pages} onClick={() => f.set({ page: f.page + 1 })}><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}
