import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Copy, ExternalLink, Globe, MapPin, MessageSquare, Minus, Phone, RefreshCw, Sparkles, Star, ThumbsDown, ThumbsUp, Wand2 } from 'lucide-react';
import { api } from '../lib/api';
import { timeAgo, useFetch } from '../lib/hooks';
import { STAGES, type LeadDetail, type Stage, type UserRow } from '../lib/types';
import { ErrorBox, Modal, PageLoader, ScoreBadge, Spinner, cx, stageLabel, stageStyle } from '../components/ui';
import { can, useAuth } from '../store/auth';
import { toast } from '../store/toast';

interface Draft { subject: string; body: string; talkingPoints: string[]; provider: string }

export function LeadDetailPage() {
  const { id } = useParams<{ id: string }>();
  const me = useAuth((s) => s.me)!;
  const { data: lead, error, loading, reload } = useFetch(() => api.get<LeadDetail>(`/leads/${id}`), [id], { pollMs: 6000 });
  const users = useFetch(() => api.get<UserRow[]>('/users'), []);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [tone, setTone] = useState<'friendly' | 'formal' | 'concise'>('friendly');

  if (loading && !lead) return <PageLoader />;
  if (error || !lead) return <ErrorBox message={error ?? 'Lead not found'} onRetry={() => reload()} />;

  const lockedForRep = me.role === 'SALES_REP' && lead.assignedTo && lead.assignedTo.id !== me.id;
  const stale = lead.scoredIcpVersion != null && lead.scoredIcpVersion < lead.icpVersion;

  async function run<T>(key: string, fn: () => Promise<T>, ok?: string) {
    setBusy(key);
    try {
      const r = await fn();
      if (ok) toast.success(ok);
      await reload(true);
      return r;
    } catch (e) {
      toast.error((e as Error).message);
      if ((e as { status?: number }).status === 409) await reload(true);
    } finally {
      setBusy(null);
    }
  }

  const setStage = (stage: Stage) => run('stage', () => api.patch(`/leads/${lead.id}`, { stage }), `Moved to ${stageLabel(stage)}`);
  const assign = (assignedToId: string | null) => run('assign', () => api.patch(`/leads/${lead.id}`, { assignedToId }), 'Owner updated');

  async function generateDraft() {
    setBusy('draft');
    try {
      setDraft(await api.post<Draft>(`/leads/${lead!.id}/outreach`, { tone }));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  const factors = lead.scoreFactors ?? [];

  return (
    <>
      <Link to="/leads" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700"><ArrowLeft className="h-4 w-4" /> Back to leads</Link>

      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{lead.name}</h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-500">
            {lead.category && <span>{lead.category}</span>}
            {lead.address && <span className="inline-flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{lead.address}</span>}
            {lead.rating != null && <span className="inline-flex items-center gap-1"><Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />{lead.rating} ({lead.reviewCount} reviews)</span>}
          </div>
        </div>
        <button className="btn-primary" onClick={() => { setDraft(null); void generateDraft(); }} disabled={busy === 'draft'}>
          <Wand2 className="h-4 w-4" /> Draft outreach email
        </button>
      </div>

      {lockedForRep && (
        <div className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          This lead is owned by {lead.assignedTo?.name}. You can view it and add notes, but not change its stage.
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          {/* AI qualification */}
          <div className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="flex items-center gap-2 font-semibold"><Sparkles className="h-4 w-4 text-brand-500" /> AI qualification</h3>
              <button className="btn-ghost py-1 text-xs" disabled={busy === 'rescore'} onClick={() => run('rescore', () => api.post(`/leads/${lead.id}/rescore`), 'Re-scoring queued')}>
                <RefreshCw className={cx('h-3.5 w-3.5', busy === 'rescore' && 'animate-spin')} /> Re-score
              </button>
            </div>
            {lead.score == null ? (
              <div className="flex items-center gap-3 py-6 text-sm text-slate-500">
                {lead.scoreStatus === 'FAILED' ? 'Scoring failed. Try re-scoring.' : <><Spinner /> The AI is evaluating this lead…</>}
              </div>
            ) : (
              <>
                <div className="flex items-center gap-5">
                  <div className="relative h-20 w-20 shrink-0">
                    <svg viewBox="0 0 36 36" className="h-20 w-20 -rotate-90">
                      <circle cx="18" cy="18" r="15.9" fill="none" className="stroke-slate-100" strokeWidth="3" />
                      <circle cx="18" cy="18" r="15.9" fill="none" strokeWidth="3" strokeLinecap="round" strokeDasharray={`${lead.score} 100`}
                        className={lead.scoreTier === 'HOT' ? 'stroke-rose-500' : lead.scoreTier === 'WARM' ? 'stroke-amber-400' : 'stroke-sky-400'} />
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center"><span className="text-xl font-semibold">{lead.score}</span></div>
                  </div>
                  <div className="min-w-0">
                    <ScoreBadge score={lead.score} tier={lead.scoreTier} status={lead.scoreStatus} stale={stale} />
                    <p className="mt-2 text-sm leading-relaxed text-slate-700">{lead.scoreReasoning}</p>
                  </div>
                </div>
                {factors.length > 0 && (
                  <ul className="mt-4 grid gap-2 sm:grid-cols-2">
                    {factors.map((f, i) => (
                      <li key={i} className="flex gap-2 rounded-lg bg-slate-50 p-2.5 text-sm">
                        {f.impact === 'positive' ? <ThumbsUp className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" /> : f.impact === 'negative' ? <ThumbsDown className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" /> : <Minus className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />}
                        <div><div className="font-medium">{f.factor}</div><div className="text-xs text-slate-500">{f.detail}</div></div>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="mt-3 text-xs text-slate-400">
                  {stale ? 'Your ideal customer profile changed — re-evaluation is queued. ' : ''}
                  Scored {lead.scoredAt && timeAgo(lead.scoredAt)} by {lead.scoreProvider} against ICP v{lead.scoredIcpVersion}.
                </p>
              </>
            )}
          </div>

          {/* Notes */}
          <div className="card p-5">
            <h3 className="mb-3 flex items-center gap-2 font-semibold"><MessageSquare className="h-4 w-4" /> Notes</h3>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!note.trim()) return;
                await run('note', () => api.post(`/leads/${lead.id}/notes`, { body: note }));
                setNote('');
              }}
            >
              <textarea className="input min-h-[80px]" placeholder="Log a call, meeting outcome, next step…" value={note} onChange={(e) => setNote(e.target.value)} maxLength={5000} />
              <div className="mt-2 flex justify-end"><button className="btn-primary" disabled={!note.trim() || busy === 'note'}>Add note</button></div>
            </form>
            <ul className="mt-4 space-y-3">
              {lead.notes.map((n) => (
                <li key={n.id} className="rounded-lg border border-slate-100 bg-slate-50/50 p-3">
                  <div className="mb-1 flex justify-between text-xs text-slate-500"><span className="font-medium text-slate-700">{n.author?.name ?? 'Former user'}</span><span>{timeAgo(n.createdAt)}</span></div>
                  <p className="whitespace-pre-wrap text-sm text-slate-700">{n.body}</p>
                </li>
              ))}
              {!lead.notes.length && <li className="text-sm text-slate-400">No notes yet.</li>}
            </ul>
          </div>
        </div>

        <div className="space-y-6">
          <div className="card space-y-4 p-5">
            <div>
              <span className="label">Stage</span>
              <div className="grid grid-cols-3 gap-1.5">
                {STAGES.map((s) => (
                  <button key={s} disabled={!!lockedForRep || busy === 'stage'} onClick={() => s !== lead.stage && setStage(s)}
                    className={cx('rounded-md px-2 py-1.5 text-xs font-medium transition disabled:cursor-not-allowed', s === lead.stage ? cx(stageStyle[s], 'ring-2 ring-current/20') : 'bg-white text-slate-500 ring-1 ring-slate-200 hover:bg-slate-50')}>
                    {stageLabel(s)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="label">Owner</span>
              {can.manage(me.role) ? (
                <select className="input" value={lead.assignedTo?.id ?? ''} disabled={busy === 'assign'} onChange={(e) => assign(e.target.value || null)}>
                  <option value="">Unassigned</option>
                  {users.data?.filter((u) => u.isActive).map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              ) : lead.assignedTo ? (
                <div className="text-sm">{lead.assignedTo.name}</div>
              ) : (
                <button className="btn-secondary w-full" onClick={() => assign(me.id)}>Claim this lead</button>
              )}
            </div>
          </div>

          <div className="card space-y-3 p-5 text-sm">
            <h3 className="font-semibold">Contact</h3>
            {lead.phone && <a href={`tel:${lead.phone}`} className="flex items-center gap-2 text-slate-700 hover:text-brand-700"><Phone className="h-4 w-4 text-slate-400" />{lead.phone}</a>}
            {lead.website && <a href={lead.website} target="_blank" rel="noreferrer noopener" className="flex items-center gap-2 truncate text-slate-700 hover:text-brand-700"><Globe className="h-4 w-4 shrink-0 text-slate-400" /><span className="truncate">{lead.website}</span><ExternalLink className="h-3 w-3 shrink-0" /></a>}
            {lead.latitude != null && <a href={`https://www.google.com/maps/search/?api=1&query=${lead.latitude},${lead.longitude}`} target="_blank" rel="noreferrer noopener" className="flex items-center gap-2 text-slate-700 hover:text-brand-700"><MapPin className="h-4 w-4 text-slate-400" />Open in Google Maps</a>}
            {lead.description && <p className="text-slate-500">{lead.description}</p>}
            <dl className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3 text-xs">
              <dt className="text-slate-500">Source</dt><dd>{lead.source}</dd>
              <dt className="text-slate-500">Campaign</dt><dd>{lead.campaign ? <Link className="text-brand-600 hover:underline" to={`/campaigns/${lead.campaign.id}`}>{lead.campaign.name}</Link> : '—'}</dd>
              <dt className="text-slate-500">Status</dt><dd>{lead.businessStatus ?? '—'}</dd>
              <dt className="text-slate-500">Added</dt><dd>{new Date(lead.createdAt).toLocaleDateString()}</dd>
            </dl>
          </div>

          <div className="card p-5">
            <h3 className="mb-3 font-semibold">Activity</h3>
            <ol className="relative space-y-3 border-l border-slate-200 pl-4">
              {lead.activities.map((a) => (
                <li key={a.id} className="text-sm">
                  <span className="absolute -left-[5px] mt-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-slate-300" />
                  <div className="text-slate-700">{a.message}</div>
                  <div className="text-xs text-slate-400">{a.actor?.name ?? 'System'} · {timeAgo(a.createdAt)}</div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>

      <Modal open={busy === 'draft' || !!draft} onClose={() => { setDraft(null); setBusy(null); }} title="AI outreach draft" wide>
        <div className="mb-4 flex items-center gap-2">
          <span className="text-sm text-slate-500">Tone</span>
          {(['friendly', 'formal', 'concise'] as const).map((t) => (
            <button key={t} onClick={() => setTone(t)} className={cx('rounded-full border px-2.5 py-1 text-xs font-medium capitalize', tone === t ? 'border-brand-500 bg-brand-50 text-brand-700' : 'border-slate-200')}>{t}</button>
          ))}
          <button className="btn-secondary ml-auto py-1 text-xs" onClick={generateDraft} disabled={busy === 'draft'}><RefreshCw className="h-3.5 w-3.5" /> Regenerate</button>
        </div>
        {busy === 'draft' || !draft ? (
          <div className="flex items-center gap-3 py-10 text-sm text-slate-500"><Spinner /> Writing a personalised email…</div>
        ) : (
          <>
            <label className="label">Subject</label>
            <input className="input mb-3" value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} />
            <label className="label">Body</label>
            <textarea className="input min-h-[220px] font-[inherit]" value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} />
            {draft.talkingPoints.length > 0 && (
              <div className="mt-3 rounded-lg bg-slate-50 p-3 text-sm">
                <div className="mb-1 font-medium">Talking points</div>
                <ul className="list-disc space-y-0.5 pl-5 text-slate-600">{draft.talkingPoints.map((t, i) => <li key={i}>{t}</li>)}</ul>
              </div>
            )}
            <div className="mt-4 flex items-center justify-between">
              <span className="text-xs text-slate-400">Generated by {draft.provider}. Review before sending.</span>
              <div className="flex gap-2">
                <button className="btn-secondary" onClick={() => { void navigator.clipboard.writeText(`Subject: ${draft.subject}\n\n${draft.body}`); toast.success('Copied to clipboard'); }}><Copy className="h-4 w-4" /> Copy</button>
                <button className="btn-primary" onClick={async () => {
                  await run('note', () => api.post(`/leads/${lead.id}/notes`, { body: `Outreach draft:\nSubject: ${draft.subject}\n\n${draft.body}` }), 'Saved to notes');
                  setDraft(null);
                }}>Save to notes</button>
              </div>
            </div>
          </>
        )}
      </Modal>
    </>
  );
}
