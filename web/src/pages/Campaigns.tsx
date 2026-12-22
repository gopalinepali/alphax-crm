import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Plus, Radar } from 'lucide-react';
import { api } from '../lib/api';
import { timeAgo, useFetch } from '../lib/hooks';
import type { Campaign } from '../lib/types';
import { CampaignStatusBadge, EmptyState, ErrorBox, Modal, PageHeader, PageLoader, TagInput } from '../components/ui';
import { can, useAuth } from '../store/auth';
import { toast } from '../store/toast';

export function CampaignProgress({ c }: { c: Campaign }) {
  const discoveryPct = c.status === 'PENDING' ? 0 : c.status === 'DISCOVERING' ? Math.min(99, Math.round((c.totalFound / c.maxResults) * 100)) : 100;
  const toScore = c.scoring.scored + c.scoring.pending + c.scoring.failed;
  const scoringPct = toScore ? Math.round(((c.scoring.scored + c.scoring.failed) / toScore) * 100) : c.status === 'COMPLETED' ? 100 : 0;
  return (
    <div className="space-y-2">
      <div>
        <div className="mb-1 flex justify-between text-xs text-slate-500"><span>Discovery</span><span>{c.totalFound} found</span></div>
        <div className="h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-blue-500 transition-all" style={{ width: `${discoveryPct}%` }} /></div>
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs text-slate-500"><span>AI scoring</span><span>{c.scoring.scored}/{toScore || c.newLeads}</span></div>
        <div className="h-1.5 rounded-full bg-slate-100"><div className="h-1.5 rounded-full bg-violet-500 transition-all" style={{ width: `${scoringPct}%` }} /></div>
      </div>
    </div>
  );
}

const SUGGESTIONS = [
  { category: 'dentist', location: 'Austin, TX' },
  { category: 'coffee shop', location: 'Seattle, WA' },
  { category: 'gym', location: 'Denver, CO' },
];

export function NewCampaignModal({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: () => void }) {
  const [form, setForm] = useState({ name: '', category: '', location: '', keywords: [] as string[], maxResults: 40 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.post('/campaigns', { ...form, name: form.name || `${form.category} in ${form.location}` });
      toast.success('Campaign started — leads will appear as they are discovered');
      setForm({ name: '', category: '', location: '', keywords: [], maxResults: 40 });
      onCreated();
      onClose();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New discovery campaign">
      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Business category</label><input className="input" placeholder="e.g. dentist" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} required minLength={2} /></div>
          <div><label className="label">Location</label><input className="input" placeholder="e.g. Austin, TX" value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} required minLength={2} /></div>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SUGGESTIONS.map((s) => (
            <button type="button" key={s.category} className="rounded-full border border-dashed border-slate-300 px-2.5 py-0.5 text-xs text-slate-500 hover:border-brand-400 hover:text-brand-700" onClick={() => setForm({ ...form, ...s })}>
              {s.category} · {s.location}
            </button>
          ))}
        </div>
        <div><label className="label">Keywords (optional)</label><TagInput value={form.keywords} onChange={(keywords) => setForm({ ...form, keywords })} placeholder="Type and press Enter, e.g. cosmetic" /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">Campaign name</label><input className="input" placeholder="Auto-generated if empty" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
          <div>
            <label className="label">Max results</label>
            <select className="input" value={form.maxResults} onChange={(e) => setForm({ ...form, maxResults: Number(e.target.value) })}>
              {[20, 40, 60].map((n) => <option key={n} value={n}>{n} businesses</option>)}
            </select>
          </div>
        </div>
        <p className="text-xs text-slate-500">Results are cached for 24h and de-duplicated against your existing leads, so re-running a search does not cost extra API calls or create duplicates.</p>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary" onClick={onClose}>Cancel</button>
          <button className="btn-primary" disabled={busy}><Radar className="h-4 w-4" />{busy ? 'Starting…' : 'Start discovery'}</button>
        </div>
      </form>
    </Modal>
  );
}

export function CampaignsPage() {
  const me = useAuth((s) => s.me);
  const [open, setOpen] = useState(false);
  const { data, error, loading, reload } = useFetch(() => api.get<Campaign[]>('/campaigns'), [], { pollMs: 3000 });

  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorBox message={error ?? 'Failed to load'} onRetry={() => reload()} />;

  return (
    <>
      <PageHeader
        title="Lead discovery"
        subtitle="Search Google Maps for businesses by category, keywords and location. New leads are enriched, de-duplicated and AI-scored in the background."
        actions={can.manage(me?.role) && <button className="btn-primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" /> New campaign</button>}
      />
      {data.length === 0 ? (
        <div className="card"><EmptyState icon={<Radar className="h-6 w-6" />} title="No campaigns yet" body="Start your first discovery campaign to fill your pipeline." action={can.manage(me?.role) && <button className="btn-primary" onClick={() => setOpen(true)}>New campaign</button>} /></div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <Link key={c.id} to={`/campaigns/${c.id}`} className="card block p-5 transition hover:border-brand-300 hover:shadow">
              <div className="mb-1 flex items-start justify-between gap-2">
                <h3 className="font-semibold leading-snug">{c.name}</h3>
                <CampaignStatusBadge status={c.status} />
              </div>
              <div className="mb-4 flex items-center gap-1 text-xs text-slate-500">
                <MapPin className="h-3 w-3" /> {c.category} in {c.location}{c.keywords.length ? ` · ${c.keywords.join(', ')}` : ''}
              </div>
              <CampaignProgress c={c} />
              <div className="mt-4 grid grid-cols-3 border-t border-slate-100 pt-3 text-center">
                <div><div className="text-lg font-semibold">{c.totalFound}</div><div className="text-xs text-slate-500">Found</div></div>
                <div><div className="text-lg font-semibold text-emerald-600">{c.newLeads}</div><div className="text-xs text-slate-500">New</div></div>
                <div><div className="text-lg font-semibold text-slate-400">{c.duplicates}</div><div className="text-xs text-slate-500">Duplicates</div></div>
              </div>
              {c.error && <p className="mt-3 truncate text-xs text-rose-600" title={c.error}>{c.error}</p>}
              <p className="mt-3 text-xs text-slate-400">Created {timeAgo(c.createdAt)}{c.createdBy ? ` by ${c.createdBy.name}` : ''}</p>
            </Link>
          ))}
        </div>
      )}
      <NewCampaignModal open={open} onClose={() => setOpen(false)} onCreated={() => reload(true)} />
    </>
  );
}
