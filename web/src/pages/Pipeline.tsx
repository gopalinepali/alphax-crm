import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Star } from 'lucide-react';
import { api } from '../lib/api';
import { useFetch } from '../lib/hooks';
import type { LeadRow, Stage } from '../lib/types';
import { ErrorBox, PageHeader, PageLoader, ScoreBadge, cx, stageLabel } from '../components/ui';
import { useAuth } from '../store/auth';
import { toast } from '../store/toast';

interface Column { stage: Stage; total: number; leads: LeadRow[] }

const accent: Record<Stage, string> = {
  NEW: 'border-t-slate-400', CONTACTED: 'border-t-blue-500', QUALIFIED: 'border-t-violet-500',
  PROPOSAL: 'border-t-amber-500', WON: 'border-t-emerald-500', LOST: 'border-t-rose-400',
};

export function PipelinePage() {
  const me = useAuth((s) => s.me)!;
  const [mine, setMine] = useState(me.role === 'SALES_REP');
  const { data, setData, error, loading, reload } = useFetch(() => api.get<Column[]>('/leads/pipeline', { mine }), [mine], { pollMs: 15_000 });
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<Stage | null>(null);

  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorBox message={error ?? 'Failed to load'} onRetry={() => reload()} />;

  async function move(leadId: string, to: Stage) {
    const from = data!.find((c) => c.leads.some((l) => l.id === leadId));
    const lead = from?.leads.find((l) => l.id === leadId);
    if (!from || !lead || from.stage === to) return;
    // Optimistic update, rolled back if the server refuses.
    const snapshot = data!;
    setData(snapshot.map((c) =>
      c.stage === from.stage ? { ...c, total: c.total - 1, leads: c.leads.filter((l) => l.id !== leadId) }
        : c.stage === to ? { ...c, total: c.total + 1, leads: [{ ...lead, stage: to }, ...c.leads].sort((a, b) => (b.score ?? -1) - (a.score ?? -1)) }
        : c));
    try {
      await api.patch(`/leads/${leadId}`, { stage: to });
      toast.success(`${lead.name} → ${stageLabel(to)}`);
    } catch (e) {
      setData(snapshot);
      toast.error((e as Error).message);
    }
  }

  return (
    <>
      <PageHeader
        title="Pipeline"
        subtitle="Drag cards between stages. Highest-scoring leads float to the top."
        actions={
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
            {[{ v: false, l: 'Everyone' }, { v: true, l: 'My leads' }].map((o) => (
              <button key={o.l} onClick={() => setMine(o.v)} className={cx('rounded-md px-3 py-1.5 font-medium', mine === o.v ? 'bg-slate-900 text-white' : 'text-slate-600')}>{o.l}</button>
            ))}
          </div>
        }
      />
      <div className="-mx-4 overflow-x-auto px-4 pb-4">
        <div className="grid min-w-[1100px] grid-cols-6 gap-3">
          {data.map((col) => (
            <div
              key={col.stage}
              onDragOver={(e) => { e.preventDefault(); setOver(col.stage); }}
              onDragLeave={() => setOver(null)}
              onDrop={(e) => { e.preventDefault(); setOver(null); const id = e.dataTransfer.getData('text/plain'); if (id) void move(id, col.stage); }}
              className={cx('flex max-h-[calc(100vh-14rem)] flex-col rounded-xl border-t-4 bg-slate-100/70 transition', accent[col.stage], over === col.stage && 'bg-brand-50 ring-2 ring-brand-200')}
            >
              <div className="flex items-center justify-between px-3 py-2.5">
                <span className="text-sm font-semibold">{stageLabel(col.stage)}</span>
                <span className="rounded-full bg-white px-2 text-xs font-medium text-slate-500">{col.total}</span>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto px-2 pb-2">
                {col.leads.map((l) => {
                  const locked = me.role === 'SALES_REP' && l.assignedTo && l.assignedTo.id !== me.id;
                  return (
                    <div
                      key={l.id}
                      draggable={!locked}
                      onDragStart={(e) => { e.dataTransfer.setData('text/plain', l.id); setDragging(l.id); }}
                      onDragEnd={() => setDragging(null)}
                      className={cx('rounded-lg border border-slate-200 bg-white p-3 shadow-sm transition', locked ? 'opacity-60' : 'cursor-grab hover:border-brand-300 hover:shadow', dragging === l.id && 'opacity-40')}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <Link to={`/leads/${l.id}`} className="text-sm font-medium leading-snug hover:text-brand-700">{l.name}</Link>
                        <ScoreBadge score={l.score} tier={l.scoreTier} status={l.scoreStatus} />
                      </div>
                      <div className="mt-1.5 flex items-center justify-between text-xs text-slate-500">
                        <span className="truncate">{l.city ?? l.category}</span>
                        {l.rating != null && <span className="inline-flex items-center gap-0.5"><Star className="h-3 w-3 fill-amber-400 text-amber-400" />{l.rating}</span>}
                      </div>
                      <div className="mt-2 text-xs text-slate-400">{l.assignedTo?.name ?? 'Unassigned'}</div>
                    </div>
                  );
                })}
                {col.total > col.leads.length && (
                  <Link to="/leads" className="block py-2 text-center text-xs font-medium text-brand-600 hover:underline">+{col.total - col.leads.length} more in list view</Link>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}
