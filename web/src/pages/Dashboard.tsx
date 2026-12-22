import { Link } from 'react-router-dom';
import { Activity as ActivityIcon, Flame, Gauge, Radar, Trophy, Users } from 'lucide-react';
import { api } from '../lib/api';
import { timeAgo, useFetch } from '../lib/hooks';
import type { Dashboard } from '../lib/types';
import { CampaignStatusBadge, ErrorBox, PageHeader, PageLoader, ScoreBadge, Stat, StageBadge, stageLabel } from '../components/ui';
import { useAuth } from '../store/auth';

const tierColor = { HOT: 'bg-rose-500', WARM: 'bg-amber-400', COLD: 'bg-sky-400' } as const;
const stageColor = { NEW: 'bg-slate-400', CONTACTED: 'bg-blue-500', QUALIFIED: 'bg-violet-500', PROPOSAL: 'bg-amber-500', WON: 'bg-emerald-500', LOST: 'bg-rose-400' } as const;

export function DashboardPage() {
  const me = useAuth((s) => s.me);
  const { data, error, loading, reload } = useFetch(() => api.get<Dashboard>('/dashboard'), [], { pollMs: 10_000 });
  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorBox message={error ?? 'Failed to load'} onRetry={() => reload()} />;

  const { totals } = data;
  const maxDay = Math.max(1, ...data.leadsPerDay.map((d) => d.count));
  const maxStage = Math.max(1, ...data.stages.map((s) => s.count));
  const tierTotal = data.tiers.reduce((a, t) => a + t.count, 0) || 1;

  return (
    <>
      <PageHeader title={`Good to see you, ${me?.name.split(' ')[0]}`} subtitle="Here's what's happening across your campaigns and pipeline." />

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat label="Total leads" value={totals.leads} icon={<Users className="h-4 w-4" />} hint={data.unscored ? `${data.unscored} awaiting AI score` : 'All leads scored'} />
        <Stat label="Hot leads" value={totals.hotLeads} icon={<Flame className="h-4 w-4" />} hint="Score ≥ 70" />
        <Stat label="Average AI score" value={totals.averageScore ?? '—'} icon={<Gauge className="h-4 w-4" />} hint={totals.staleLeads ? `${totals.staleLeads} being re-evaluated` : 'Up to date with your ICP'} />
        <Stat label="Win rate" value={totals.winRate != null ? `${totals.winRate}%` : '—'} icon={<Trophy className="h-4 w-4" />} hint={`${totals.activeCampaigns} active of ${totals.campaigns} campaigns`} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="card p-5 lg:col-span-2">
          <h3 className="mb-4 text-sm font-semibold">New leads · last 14 days</h3>
          <div className="flex h-40 items-end gap-1.5">
            {data.leadsPerDay.map((d) => (
              <div key={d.date} className="group relative flex flex-1 flex-col items-center justify-end">
                <div className="w-full rounded-t bg-brand-500/80 transition group-hover:bg-brand-600" style={{ height: `${(d.count / maxDay) * 100}%`, minHeight: d.count ? 4 : 1 }} />
                <span className="pointer-events-none absolute -top-6 hidden rounded bg-slate-900 px-1.5 py-0.5 text-xs text-white group-hover:block">{d.count}</span>
              </div>
            ))}
          </div>
          <div className="mt-2 flex justify-between text-xs text-slate-400">
            <span>{new Date(data.leadsPerDay[0]!.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
            <span>Today</span>
          </div>
        </div>

        <div className="card p-5">
          <h3 className="mb-4 text-sm font-semibold">Lead quality</h3>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
            {data.tiers.map((t) => <div key={t.tier} className={tierColor[t.tier]} style={{ width: `${(t.count / tierTotal) * 100}%` }} />)}
          </div>
          <div className="mt-4 space-y-2">
            {data.tiers.map((t) => (
              <Link key={t.tier} to="/leads" className="flex items-center justify-between rounded-lg px-2 py-1.5 text-sm hover:bg-slate-50">
                <span className="flex items-center gap-2"><span className={`h-2.5 w-2.5 rounded-full ${tierColor[t.tier]}`} />{t.tier.charAt(0) + t.tier.slice(1).toLowerCase()}</span>
                <span className="font-medium">{t.count}</span>
              </Link>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <h3 className="mb-4 text-sm font-semibold">Pipeline</h3>
          <div className="space-y-2.5">
            {data.stages.map((s) => (
              <div key={s.stage}>
                <div className="mb-1 flex justify-between text-xs"><span className="text-slate-600">{stageLabel(s.stage)}</span><span className="font-medium">{s.count}</span></div>
                <div className="h-2 rounded-full bg-slate-100"><div className={`h-2 rounded-full ${stageColor[s.stage]}`} style={{ width: `${(s.count / maxStage) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </div>

        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Top open leads</h3>
            <Link to="/leads" className="text-xs font-medium text-brand-600 hover:underline">View all</Link>
          </div>
          {data.topLeads.length ? (
            <ul className="divide-y divide-slate-100">
              {data.topLeads.map((l) => (
                <li key={l.id}>
                  <Link to={`/leads/${l.id}`} className="flex items-center justify-between gap-2 py-2 hover:text-brand-700">
                    <div className="min-w-0"><div className="truncate text-sm font-medium">{l.name}</div><div className="text-xs text-slate-500">{l.city} · <StageBadge stage={l.stage} /></div></div>
                    <ScoreBadge score={l.score} tier={l.scoreTier} status="SCORED" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : <p className="text-sm text-slate-500">No scored leads yet.</p>}
        </div>

        <div className="card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent campaigns</h3>
            <Link to="/campaigns" className="text-xs font-medium text-brand-600 hover:underline">Discovery</Link>
          </div>
          {data.recentCampaigns.length ? (
            <ul className="space-y-3">
              {data.recentCampaigns.map((c) => (
                <li key={c.id}>
                  <Link to={`/campaigns/${c.id}`} className="block rounded-lg p-2 hover:bg-slate-50">
                    <div className="flex items-center justify-between"><span className="truncate text-sm font-medium">{c.name}</span><CampaignStatusBadge status={c.status} /></div>
                    <div className="mt-1 text-xs text-slate-500">{c.newLeads} new · {c.duplicates} duplicates · {timeAgo(c.createdAt)}</div>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <div className="py-6 text-center text-sm text-slate-500"><Radar className="mx-auto mb-2 h-6 w-6 text-slate-300" />No campaigns yet.</div>
          )}
        </div>

        <div className="card p-5 lg:col-span-3">
          <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold"><ActivityIcon className="h-4 w-4" /> Recent activity</h3>
          <ul className="grid gap-x-8 gap-y-2 md:grid-cols-2">
            {data.recentActivity.map((a) => (
              <li key={a.id} className="flex items-start justify-between gap-3 text-sm">
                <span className="text-slate-700">
                  {a.actor && <span className="font-medium">{a.actor.name}: </span>}
                  {a.message}
                  {a.lead && <> · <Link className="text-brand-600 hover:underline" to={`/leads/${a.lead.id}`}>{a.lead.name}</Link></>}
                </span>
                <span className="shrink-0 text-xs text-slate-400">{timeAgo(a.createdAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  );
}
