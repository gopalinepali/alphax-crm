import { useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Sparkles } from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../store/auth';

function Shell({ title, subtitle, children }: { title: string; subtitle: string; children: ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-slate-900 p-12 text-white lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand-600 font-bold">A</div>
          <span className="text-lg font-semibold">AlphaX CRM</span>
        </div>
        <div>
          <h2 className="text-3xl font-semibold leading-tight">Find the businesses that fit.<br />Let AI tell you who to call first.</h2>
          <ul className="mt-6 space-y-2 text-slate-300">
            <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand-500" /> Discover leads from Google Maps by category and location</li>
            <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand-500" /> AI scores every lead against your ideal customer, with reasons</li>
            <li className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-brand-500" /> Work them through a shared pipeline with your team</li>
          </ul>
        </div>
        <p className="text-xs text-slate-500">Technical assessment build</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">
          <h1 className="text-2xl font-semibold">{title}</h1>
          <p className="mb-6 mt-1 text-sm text-slate-500">{subtitle}</p>
          {children}
        </div>
      </div>
    </div>
  );
}

const DEMO = [
  { label: 'Admin', email: 'admin@acme.test' },
  { label: 'Manager', email: 'manager@acme.test' },
  { label: 'Sales rep', email: 'rep@acme.test' },
  { label: 'Other org', email: 'admin@globex.test' },
];

export function LoginPage() {
  const setToken = useAuth((s) => s.setToken);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e?: FormEvent, creds = { email, password }) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.post<{ token: string }>('/auth/login', creds);
      setToken(token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Sign in" subtitle="Welcome back. Sign in to your workspace.">
      <form onSubmit={submit} className="space-y-4">
        <div>
          <label className="label" htmlFor="email">Email</label>
          <input id="email" className="input" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        </div>
        <div>
          <label className="label" htmlFor="password">Password</label>
          <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
        </div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
      <div className="mt-6 rounded-lg border border-dashed border-slate-300 p-3">
        <p className="mb-2 text-xs font-medium text-slate-500">Demo accounts (password <code>Password123!</code>)</p>
        <div className="grid grid-cols-2 gap-2">
          {DEMO.map((d) => (
            <button key={d.email} type="button" className="btn-secondary px-2 py-1.5 text-xs" disabled={busy} onClick={() => submit(undefined, { email: d.email, password: 'Password123!' })}>
              {d.label}
            </button>
          ))}
        </div>
      </div>
      <p className="mt-6 text-center text-sm text-slate-500">
        New here? <Link className="font-medium text-brand-600 hover:underline" to="/register">Create an organization</Link>
      </p>
    </Shell>
  );
}

export function RegisterPage() {
  const setToken = useAuth((s) => s.setToken);
  const [form, setForm] = useState({ organizationName: '', name: '', email: '', password: '' });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token } = await api.post<{ token: string }>('/auth/register', form);
      setToken(token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Shell title="Create your organization" subtitle="You'll be the admin. Invite your team afterwards.">
      <form onSubmit={submit} className="space-y-4">
        <div><label className="label">Organization name</label><input className="input" value={form.organizationName} onChange={set('organizationName')} required minLength={2} /></div>
        <div><label className="label">Your name</label><input className="input" value={form.name} onChange={set('name')} required /></div>
        <div><label className="label">Work email</label><input className="input" type="email" value={form.email} onChange={set('email')} required /></div>
        <div><label className="label">Password</label><input className="input" type="password" value={form.password} onChange={set('password')} required minLength={8} placeholder="At least 8 characters" /></div>
        {error && <p className="text-sm text-rose-600">{error}</p>}
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creating…' : 'Create organization'}</button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-500">
        Already have an account? <Link className="font-medium text-brand-600 hover:underline" to="/login">Sign in</Link>
      </p>
    </Shell>
  );
}
