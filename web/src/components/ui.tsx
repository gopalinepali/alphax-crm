import { useEffect, type ReactNode } from 'react';
import { CheckCircle2, Loader2, X, XCircle, Info } from 'lucide-react';
import type { CampaignStatus, ScoreStatus, Stage, Tier } from '../lib/types';
import { useToast } from '../store/toast';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

export function Spinner({ className = 'h-5 w-5' }: { className?: string }) {
  return <Loader2 className={cx('animate-spin text-slate-400', className)} />;
}

export function PageLoader() {
  return (
    <div className="flex h-64 items-center justify-center">
      <Spinner className="h-7 w-7" />
    </div>
  );
}

export function ErrorBox({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="card flex items-center justify-between border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
      <span>{message}</span>
      {onRetry && (
        <button className="btn-secondary" onClick={onRetry}>
          Retry
        </button>
      )}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: ReactNode; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-3 rounded-full bg-slate-100 p-3 text-slate-400">{icon}</div>
      <h3 className="font-medium text-slate-900">{title}</h3>
      {body && <p className="mt-1 max-w-sm text-sm text-slate-500">{body}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

const tierStyle: Record<Tier, string> = {
  HOT: 'bg-rose-50 text-rose-700 ring-rose-200',
  WARM: 'bg-amber-50 text-amber-700 ring-amber-200',
  COLD: 'bg-sky-50 text-sky-700 ring-sky-200',
};

export function ScoreBadge({
  score, tier, status, stale,
}: { score: number | null; tier: Tier | null; status: ScoreStatus; stale?: boolean }) {
  if (status === 'PENDING' || status === 'SCORING') {
    if (score == null)
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">
          <Spinner className="h-3 w-3" /> Scoring
        </span>
      );
  }
  if (status === 'FAILED' && score == null) return <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-500">Failed</span>;
  if (score == null || !tier) return <span className="text-xs text-slate-400">—</span>;
  return (
    <span
      title={stale ? 'Scored against an older ideal customer profile; re-evaluation queued' : `${tier} lead`}
      className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset', tierStyle[tier], stale && 'opacity-60')}
    >
      {score}
      <span className="font-medium opacity-70">{tier}</span>
      {(stale || status === 'SCORING' || status === 'PENDING') && <Spinner className="h-3 w-3" />}
    </span>
  );
}

export const stageStyle: Record<Stage, string> = {
  NEW: 'bg-slate-100 text-slate-700',
  CONTACTED: 'bg-blue-50 text-blue-700',
  QUALIFIED: 'bg-violet-50 text-violet-700',
  PROPOSAL: 'bg-amber-50 text-amber-700',
  WON: 'bg-emerald-50 text-emerald-700',
  LOST: 'bg-rose-50 text-rose-700',
};
export const stageLabel = (s: Stage) => s.charAt(0) + s.slice(1).toLowerCase();

export function StageBadge({ stage }: { stage: Stage }) {
  return <span className={cx('rounded-md px-2 py-0.5 text-xs font-medium', stageStyle[stage])}>{stageLabel(stage)}</span>;
}

const campaignStyle: Record<CampaignStatus, string> = {
  PENDING: 'bg-slate-100 text-slate-600',
  DISCOVERING: 'bg-blue-50 text-blue-700',
  SCORING: 'bg-violet-50 text-violet-700',
  COMPLETED: 'bg-emerald-50 text-emerald-700',
  FAILED: 'bg-rose-50 text-rose-700',
  CANCELLED: 'bg-slate-100 text-slate-500',
};

export function CampaignStatusBadge({ status }: { status: CampaignStatus }) {
  const active = status === 'DISCOVERING' || status === 'SCORING' || status === 'PENDING';
  return (
    <span className={cx('inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium', campaignStyle[status])}>
      {active && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />}
      {status.charAt(0) + status.slice(1).toLowerCase()}
    </span>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-[10vh] backdrop-blur-sm" onMouseDown={onClose}>
      <div className={cx('card w-full p-6', wide ? 'max-w-2xl' : 'max-w-lg')} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-modal>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="btn-ghost p-1" onClick={onClose} aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Toasts() {
  const { toasts, dismiss } = useToast();
  return (
    <div className="pointer-events-none fixed bottom-4 right-4 z-[60] flex w-80 flex-col gap-2">
      {toasts.map((t) => (
        <div key={t.id} className="card pointer-events-auto flex items-start gap-2 p-3 text-sm shadow-lg">
          {t.kind === 'success' ? <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-500" /> : t.kind === 'error' ? <XCircle className="h-5 w-5 shrink-0 text-rose-500" /> : <Info className="h-5 w-5 shrink-0 text-brand-500" />}
          <span className="flex-1">{t.message}</span>
          <button onClick={() => dismiss(t.id)} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}

export function TagInput({ value, onChange, placeholder }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string }) {
  const add = (raw: string) => {
    const items = raw.split(',').map((s) => s.trim()).filter(Boolean);
    if (items.length) onChange([...new Set([...value, ...items])]);
  };
  return (
    <div className="input flex min-h-[42px] flex-wrap items-center gap-1.5 py-1.5">
      {value.map((t) => (
        <span key={t} className="inline-flex items-center gap-1 rounded-md bg-brand-50 px-2 py-0.5 text-xs font-medium text-brand-700">
          {t}
          <button type="button" onClick={() => onChange(value.filter((x) => x !== t))} className="hover:text-brand-900" aria-label={`Remove ${t}`}>
            <X className="h-3 w-3" />
          </button>
        </span>
      ))}
      <input
        className="min-w-[8rem] flex-1 border-0 p-0 text-sm focus:outline-none focus:ring-0"
        placeholder={value.length ? '' : placeholder}
        onKeyDown={(e) => {
          const el = e.currentTarget;
          if ((e.key === 'Enter' || e.key === ',') && el.value.trim()) {
            e.preventDefault();
            add(el.value);
            el.value = '';
          } else if (e.key === 'Backspace' && !el.value && value.length) {
            onChange(value.slice(0, -1));
          }
        }}
        onBlur={(e) => {
          if (e.currentTarget.value.trim()) {
            add(e.currentTarget.value);
            e.currentTarget.value = '';
          }
        }}
      />
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-slate-500">{label}</span>
        {icon && <span className="text-slate-400">{icon}</span>}
      </div>
      <div className="mt-2 text-3xl font-semibold tracking-tight">{value}</div>
      {hint && <div className="mt-1 text-xs text-slate-500">{hint}</div>}
    </div>
  );
}
