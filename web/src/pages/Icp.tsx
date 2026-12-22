import { useEffect, useState } from 'react';
import { Lightbulb, Save, Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { useFetch } from '../lib/hooks';
import type { Icp } from '../lib/types';
import { ErrorBox, Modal, PageHeader, PageLoader, Spinner, TagInput } from '../components/ui';
import { can, useAuth } from '../store/auth';
import { toast } from '../store/toast';

type Form = Omit<Icp, 'version' | 'updatedAt' | 'leadStats'>;
interface Suggestion extends Form { rationale: string; provider: string }

export function IcpPage() {
  const me = useAuth((s) => s.me);
  const editable = can.manage(me?.role);
  const { data, error, loading, reload } = useFetch(() => api.get<Icp>('/icp'), [], { pollMs: 5000 });
  const [form, setForm] = useState<Form | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [aiInput, setAiInput] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [suggestion, setSuggestion] = useState<Suggestion | null>(null);

  useEffect(() => {
    if (data && !dirty) {
      const { version: _v, updatedAt: _u, leadStats: _l, ...rest } = data;
      setForm(rest);
    }
  }, [data, dirty]);

  if (loading && !data) return <PageLoader />;
  if (error || !data || !form) return <ErrorBox message={error ?? 'Failed to load'} onRetry={() => reload()} />;

  const update = (patch: Partial<Form>) => { setForm({ ...form, ...patch }); setDirty(true); };

  async function save() {
    setSaving(true);
    try {
      const r = await api.put<Icp & { reevaluating: boolean }>('/icp', form);
      toast.success(r.reevaluating ? `Saved as v${r.version}. Re-evaluating all leads in the background.` : 'No changes to save');
      setDirty(false);
      await reload(true);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function suggest() {
    setAiBusy(true);
    try {
      setSuggestion(await api.post<Suggestion>('/icp/suggest', { businessDescription: aiInput }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setAiBusy(false);
    }
  }

  const stats = data.leadStats;
  return (
    <>
      <PageHeader
        title="Ideal customer profile"
        subtitle="The AI scores every lead against these criteria. Changing them re-evaluates all existing leads automatically."
        actions={editable && (
          <>
            <button className="btn-secondary" onClick={() => { setSuggestion(null); setAiOpen(true); }}><Sparkles className="h-4 w-4" /> Generate with AI</button>
            <button className="btn-primary" onClick={save} disabled={!dirty || saving}><Save className="h-4 w-4" />{saving ? 'Saving…' : 'Save & re-evaluate'}</button>
          </>
        )}
      />

      <div className="mb-4 flex flex-wrap items-center gap-3 text-sm">
        <span className="rounded-full bg-slate-900 px-2.5 py-0.5 text-xs font-semibold text-white">v{data.version}</span>
        <span className="text-slate-500">Last updated {new Date(data.updatedAt).toLocaleString()}</span>
        {stats && stats.pendingReevaluation > 0 && (
          <span className="inline-flex items-center gap-2 rounded-full bg-violet-50 px-3 py-1 text-xs font-medium text-violet-700">
            <Spinner className="h-3 w-3 text-violet-500" /> Re-evaluating {stats.pendingReevaluation} of {stats.total} leads
          </span>
        )}
        {!editable && <span className="text-amber-700">Read-only — managers and admins can edit.</span>}
      </div>

      <fieldset disabled={!editable} className="grid gap-6 lg:grid-cols-3">
        <div className="card space-y-5 p-6 lg:col-span-2">
          <div>
            <label className="label">What you sell & who to</label>
            <textarea className="input min-h-[90px]" value={form.description} onChange={(e) => update({ description: e.target.value })} placeholder="e.g. We build websites and run local SEO for independent dental clinics." />
            <p className="mt-1 text-xs text-slate-500">Sent to the AI as context for every score and outreach email.</p>
          </div>
          <div><label className="label">Target business categories</label><TagInput value={form.targetCategories} onChange={(v) => update({ targetCategories: v })} placeholder="dentist, orthodontist…" /></div>
          <div><label className="label">Target locations</label><TagInput value={form.targetLocations} onChange={(v) => update({ targetLocations: v })} placeholder="Austin, Dallas…" /></div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div><label className="label">Positive keywords</label><TagInput value={form.keywords} onChange={(v) => update({ keywords: v })} placeholder="family, cosmetic…" /></div>
            <div><label className="label">Excluded keywords</label><TagInput value={form.excludedKeywords} onChange={(v) => update({ excludedKeywords: v })} placeholder="franchise, chain…" /></div>
          </div>
        </div>
        <div className="card space-y-5 p-6">
          <div>
            <label className="label">Minimum Google rating</label>
            <input type="number" step="0.1" min={0} max={5} className="input" value={form.minRating ?? ''} onChange={(e) => update({ minRating: e.target.value === '' ? null : Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">Minimum review count</label>
            <input type="number" min={0} className="input" value={form.minReviews ?? ''} onChange={(e) => update({ minReviews: e.target.value === '' ? null : Number(e.target.value) })} />
          </div>
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" className="h-4 w-4 rounded border-slate-300" checked={form.requireWebsite} onChange={(e) => update({ requireWebsite: e.target.checked })} />
            Must have a website
          </label>
          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <Lightbulb className="mb-1 h-4 w-4 text-amber-500" />
            Thresholds are guidance, not hard filters: the AI weighs them with everything else and explains its reasoning on each lead.
          </div>
        </div>
      </fieldset>

      <Modal open={aiOpen} onClose={() => setAiOpen(false)} title="Generate ICP with AI" wide>
        <label className="label">Describe your business and best customers</label>
        <textarea className="input min-h-[100px]" value={aiInput} onChange={(e) => setAiInput(e.target.value)} placeholder="We sell online booking and payments software. Our best customers are busy, well-reviewed independent hair salons and barbershops that still take bookings by phone." />
        <div className="mt-3 flex justify-end"><button className="btn-primary" disabled={aiInput.trim().length < 10 || aiBusy} onClick={suggest}>{aiBusy ? <Spinner className="h-4 w-4 text-white" /> : <Sparkles className="h-4 w-4" />} Suggest profile</button></div>
        {suggestion && (
          <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 text-sm">
            <p className="text-slate-600">{suggestion.rationale}</p>
            <dl className="grid grid-cols-[9rem_1fr] gap-y-1.5">
              <dt className="text-slate-500">Categories</dt><dd>{suggestion.targetCategories.join(', ') || '—'}</dd>
              <dt className="text-slate-500">Keywords</dt><dd>{suggestion.keywords.join(', ') || '—'}</dd>
              <dt className="text-slate-500">Excluded</dt><dd>{suggestion.excludedKeywords.join(', ') || '—'}</dd>
              <dt className="text-slate-500">Min rating / reviews</dt><dd>{suggestion.minRating ?? '—'} / {suggestion.minReviews ?? '—'}</dd>
              <dt className="text-slate-500">Website required</dt><dd>{suggestion.requireWebsite ? 'Yes' : 'No'}</dd>
            </dl>
            <div className="flex items-center justify-between pt-2">
              <span className="text-xs text-slate-400">By {suggestion.provider}. Locations are kept as they are.</span>
              <button className="btn-primary" onClick={() => {
                const { rationale: _r, provider: _p, ...s } = suggestion;
                update({ ...s, targetLocations: form.targetLocations });
                setAiOpen(false);
                toast.info('Suggestion applied — review and save to re-evaluate leads');
              }}>Apply to form</button>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}
