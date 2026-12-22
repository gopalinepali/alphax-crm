import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Ban, RotateCw } from 'lucide-react';
import { api } from '../lib/api';
import { timeAgo, useFetch } from '../lib/hooks';
import type { Campaign, LeadRow, Paged } from '../lib/types';
import { CampaignStatusBadge, ErrorBox, PageLoader, ScoreBadge, StageBadge } from '../components/ui';
import { CampaignProgress } from './Campaigns';
import { can, useAuth } from '../store/auth';
import { toast } from '../store/toast';

export function CampaignDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useAuth((s) => s.me);
  const c = useFetch(() => api.get<Campaign>(`/campaigns/${id}`), [id], { pollMs: 2500 });
  const leads = useFetch(() => api.get<Paged<LeadRow>>('/leads', { campaignId: id, sort: 'score', order: 'desc', pageSize: 10 }), [id], { pollMs: 4000 });

  if (c.loading && !c.data) return <PageLoader />;
  if (c.error || !c.data) return <ErrorBox message={c.error ?? 'Not found'} onRetry={() => c.reload()} />;
  const campaign = c.data;
  const running = ['PENDING', 'DISCOVERING'].includes(campaign.status);

  const action = async (path: string, msg: string) => {
    try {
      await api.post(`/campaigns/${campaign.id}/${path}`);
      toast.success(msg);
      void c.reload(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <>
      <Link to="/campaigns" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" /> All campaigns</Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3"><h1 className="text-2xl font-semibold tracking-tight">{campaign.name}</h1><CampaignStatusBadge status={campaign.status} /></div>
          <p className="mt-1 text-sm text-slate-500">{campaign.category}{campaign.keywords.length ? ` (${campaign.keywords.join(', ')})` : ''} in {campaign.location} · up to {campaign.maxResults} results</p>
        </div>
        {can.manage(me?.role) && (
          <div className="flex gap-2">
            {running && <button className="btn-secondary" onClick={() => action('cancel', 'Campaign cancelled')}><Ban className="h-4 w-4" /> Cancel</button>}
            {['COMPLETED', 'FAILED', 'CANCELLED'].includes(campaign.status) && <button className="btn-secondary" onClick={() => action('rerun', 'Discovery re-run queued')}><RotateCw className="h-4 w-4" /> Re-run</button>}
          </div>
        )}
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="card p-5">
          <h3 className="mb-4 font-semibold">Progress</h3>
          <CampaignProgress c={campaign} />
          <dl className="mt-5 grid grid-cols-2 gap-y-2 text-sm">
            <dt className="text-slate-500">Businesses found</dt><dd className="text-right font-medium">{campaign.totalFound}</dd>
            <dt className="text-slate-500">New leads</dt><dd className="text-right font-medium text-emerald-600">{campaign.newLeads}</dd>
            <dt className="text-slate-500">Duplicates skipped</dt><dd className="text-right font-medium">{campaign.duplicates}</dd>
            <dt className="text-slate-500">Scored</dt><dd className="text-right font-medium">{campaign.scoring.scored}</dd>
            {campaign.scoring.failed > 0 && <><dt className="text-slate-500">Scoring failed</dt><dd className="text-right font-medium text-rose-600">{campaign.scoring.failed}</dd></>}
          </dl>
          {campaign.error && <p className="mt-4 rounded-lg bg-rose-50 p-3 text-xs text-rose-700">{campaign.error}</p>}
        </div>

        <div className="card overflow-hidden lg:col-span-2">
          <div className="flex items-center justify-between px-5 py-4">
            <h3 className="font-semibold">Top leads from this campaign</h3>
            <Link to={`/leads?campaignId=${campaign.id}`} className="text-sm font-medium text-brand-600 hover:underline">View all {leads.data?.total ?? ''}</Link>
          </div>
          <ul className="divide-y divide-slate-100 border-t border-slate-100">
            {leads.data?.items.map((l) => (
              <li key={l.id}>
                <Link to={`/leads/${l.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-slate-50">
                  <div className="min-w-0"><div className="truncate text-sm font-medium">{l.name}</div><div className="text-xs text-slate-500">{l.address}</div></div>
                  <div className="flex shrink-0 items-center gap-2"><StageBadge stage={l.stage} /><ScoreBadge score={l.score} tier={l.scoreTier} status={l.scoreStatus} /></div>
                </Link>
              </li>
            ))}
            {leads.data?.items.length === 0 && <li className="px-5 py-8 text-center text-sm text-slate-500">{running ? 'Searching…' : 'No new leads from this campaign.'}</li>}
          </ul>
        </div>

        <div className="card p-5 lg:col-span-3">
          <h3 className="mb-3 font-semibold">Log</h3>
          <ul className="space-y-1.5 text-sm">
            {campaign.activities?.map((a) => (
              <li key={a.id} className="flex justify-between gap-4"><span className="text-slate-700">{a.message}</span><span className="shrink-0 text-xs text-slate-400">{timeAgo(a.createdAt)}</span></li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
