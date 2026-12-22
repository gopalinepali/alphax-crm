import { useState, type FormEvent } from 'react';
import { UserPlus } from 'lucide-react';
import { api } from '../lib/api';
import { useFetch } from '../lib/hooks';
import type { Role, UserRow } from '../lib/types';
import { ErrorBox, Modal, PageHeader, PageLoader, cx } from '../components/ui';
import { can, useAuth } from '../store/auth';
import { toast } from '../store/toast';

const roleLabel: Record<Role, string> = { ADMIN: 'Admin', MANAGER: 'Manager', SALES_REP: 'Sales rep' };
const roleHelp: Record<Role, string> = {
  ADMIN: 'Everything, including managing users',
  MANAGER: 'Run campaigns, edit the ICP, assign leads',
  SALES_REP: 'Work assigned or unclaimed leads',
};

export function TeamPage() {
  const me = useAuth((s) => s.me)!;
  const isAdmin = can.admin(me.role);
  const { data, error, loading, reload } = useFetch(() => api.get<UserRow[]>('/users'), []);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'SALES_REP' as Role });
  const [busy, setBusy] = useState(false);

  if (loading && !data) return <PageLoader />;
  if (error || !data) return <ErrorBox message={error ?? 'Failed to load'} onRetry={() => reload()} />;

  async function update(id: string, patch: Partial<Pick<UserRow, 'role' | 'isActive'>>) {
    try {
      await api.patch(`/users/${id}`, patch);
      toast.success('User updated');
      await reload(true);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }

  async function invite(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api.post('/users', form);
      toast.success(`${form.name} added. Share their temporary password securely.`);
      setForm({ name: '', email: '', password: '', role: 'SALES_REP' });
      setOpen(false);
      await reload(true);
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title="Team"
        subtitle={`${data.filter((u) => u.isActive).length} active members in ${me.organization.name}`}
        actions={isAdmin && <button className="btn-primary" onClick={() => setOpen(true)}><UserPlus className="h-4 w-4" /> Add member</button>}
      />
      <div className="card overflow-hidden">
        <table className="min-w-full divide-y divide-slate-200">
          <thead className="bg-slate-50"><tr><th className="th">Member</th><th className="th">Role</th><th className="th">Assigned leads</th><th className="th">Status</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {data.map((u) => (
              <tr key={u.id} className={cx(!u.isActive && 'bg-slate-50/50 text-slate-400')}>
                <td className="td"><div className="font-medium">{u.name}{u.id === me.id && <span className="ml-2 text-xs text-slate-400">(you)</span>}</div><div className="text-xs text-slate-500">{u.email}</div></td>
                <td className="td">
                  {isAdmin && u.id !== me.id ? (
                    <select className="input w-auto py-1" value={u.role} onChange={(e) => update(u.id, { role: e.target.value as Role })}>
                      {(Object.keys(roleLabel) as Role[]).map((r) => <option key={r} value={r}>{roleLabel[r]}</option>)}
                    </select>
                  ) : roleLabel[u.role]}
                </td>
                <td className="td">{u._count?.assignedLeads ?? 0}</td>
                <td className="td">
                  {isAdmin && u.id !== me.id ? (
                    <button className={u.isActive ? 'btn-secondary py-1 text-xs' : 'btn-primary py-1 text-xs'} onClick={() => update(u.id, { isActive: !u.isActive })}>
                      {u.isActive ? 'Deactivate' : 'Reactivate'}
                    </button>
                  ) : <span className={cx('rounded-full px-2 py-0.5 text-xs font-medium', u.isActive ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{u.isActive ? 'Active' : 'Inactive'}</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-6 grid gap-3 sm:grid-cols-3">
        {(Object.keys(roleLabel) as Role[]).map((r) => (
          <div key={r} className="card p-4 text-sm"><div className="font-medium">{roleLabel[r]}</div><div className="text-slate-500">{roleHelp[r]}</div></div>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Add team member">
        <form onSubmit={invite} className="space-y-4">
          <div><label className="label">Name</label><input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></div>
          <div><label className="label">Email</label><input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required /></div>
          <div><label className="label">Temporary password</label><input className="input" type="text" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required /></div>
          <div>
            <label className="label">Role</label>
            <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {(Object.keys(roleLabel) as Role[]).map((r) => <option key={r} value={r}>{roleLabel[r]} — {roleHelp[r]}</option>)}
            </select>
          </div>
          <div className="flex justify-end gap-2"><button type="button" className="btn-secondary" onClick={() => setOpen(false)}>Cancel</button><button className="btn-primary" disabled={busy}>Add member</button></div>
        </form>
      </Modal>
    </>
  );
}
