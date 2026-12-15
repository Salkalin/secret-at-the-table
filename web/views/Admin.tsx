import { useEffect, useState } from 'react';
import { api } from '../api';
import { Card, Input, PrimaryBtn, Btn } from '../ui';
import { ScenariosTab } from './admin/ScenariosTab';

// ============================================================
// TYPES
// ============================================================

type Host = {
  id: string;
  email: string;
  active: boolean;
  createdAt: string;
  firstName: string | null;
  lastName: string | null;
  expiresAt: string | null;
  description: string | null;
  phone: string | null;
  address: string | null;
};

type SessionRow = {
  id: string; code: string; scenario: string; status: string;
  createdAt: string; endedAt: string | null;
  hostEmail: string | null; playersCount: number; logsCount: number;
};

type LogRow = {
  id: string; level: string; event: string; actor: string | null;
  payload: any; createdAt: string;
};

// ============================================================
// ROOT
// ============================================================

export default function Admin() {
  const [tab, setTab] = useState<'hosts' | 'logs' | 'scenarios' | 'leads'>('hosts');
  const [pwOpen, setPwOpen] = useState(false);

  return (
    <div className="max-w-[1400px] mx-auto p-6 space-y-6">
      <div className="flex justify-between items-center flex-wrap gap-3">
        <h1 className="text-4xl">Админ-панель</h1>
        <div className="flex gap-2 flex-wrap">
          <TabBtn active={tab === 'hosts'} onClick={() => setTab('hosts')}>
            Ведущие
          </TabBtn>
          <TabBtn active={tab === 'logs'} onClick={() => setTab('logs')}>
            Мониторинг игр
          </TabBtn>
          <TabBtn active={tab === 'scenarios'} onClick={() => setTab('scenarios')}>
            Сценарии
          </TabBtn>
          <TabBtn active={tab === 'leads'} onClick={() => setTab('leads')}>
            Заявки
          </TabBtn>
          <Btn onClick={() => setPwOpen(true)}>Сменить пароль</Btn>
          <Btn
            onClick={async () => {
              await api('/api/logout', { method: 'POST' });
              location.href = '/';
            }}
          >
            Выйти
          </Btn>
        </div>
      </div>

      {tab === 'hosts' && <HostsTab />}
      {tab === 'logs' && <LogsTab />}
      {tab === 'scenarios' && <ScenariosTab />}
      {tab === 'leads' && <LeadsTab />}
      {pwOpen && <ChangePasswordModal onClose={() => setPwOpen(false)} />}
    </div>
  );
}

function ChangePasswordModal({ onClose }: { onClose: () => void }) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [msg, setMsg] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErr('');
    if (newPassword.length < 8) {
      return setErr('Новый пароль должен содержать минимум 8 символов.');
    }
    if (newPassword !== confirmPassword) {
      return setErr('Новый пароль и подтверждение не совпадают.');
    }
    setBusy(true);
    try {
      await api('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword })
      });
      setMsg('Пароль изменён. Остальные устройства разлогинены.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (e: any) {
      const code = e?.message;
      setErr(
        code === 'bad_current_password'
          ? 'Неверный текущий пароль.'
          : code === 'weak_password'
          ? 'Новый пароль должен содержать от 8 до 128 символов.'
          : code === 'unauthorized'
          ? 'Сессия истекла — войдите заново.'
          : 'Не удалось изменить пароль.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-panel border border-line rounded-2xl p-6 max-w-md w-full">
        <h3 className="text-xl font-serif mb-4">Сменить пароль администратора</h3>
        <form onSubmit={submit} className="space-y-3">
          <Input
            type="password"
            placeholder="Текущий пароль"
            value={currentPassword}
            onChange={(e: any) => setCurrentPassword(e.target.value)}
            required
          />
          <Input
            type="password"
            placeholder="Новый пароль (от 8 символов)"
            value={newPassword}
            onChange={(e: any) => setNewPassword(e.target.value)}
            required
          />
          <Input
            type="password"
            placeholder="Повторите новый пароль"
            value={confirmPassword}
            onChange={(e: any) => setConfirmPassword(e.target.value)}
            required
          />
          {err && <div className="text-sm text-red-400">{err}</div>}
          {msg && <div className="text-sm text-green-400">{msg}</div>}
          <div className="flex gap-2 justify-end pt-2">
            <Btn type="button" onClick={onClose}>Закрыть</Btn>
            <PrimaryBtn type="submit" disabled={busy}>
              {busy ? 'Сохранение…' : 'Изменить пароль'}
            </PrimaryBtn>
          </div>
        </form>
      </div>
    </div>
  );
}

function TabBtn({ active, onClick, children }: any) {
  return (
    <button
      onClick={onClick}
      className={
        'px-4 py-2 rounded-lg border text-sm font-medium transition ' +
        (active ? 'bg-accent text-white border-accent' : 'bg-panel border-line')
      }
    >
      {children}
    </button>
  );
}

// ============================================================
// HOSTS (unchanged)
// ============================================================

function hostErrorMessage(e: any): string {
  const code = e?.message || '';
  const d = e?.data || {};
  switch (code) {
    case 'exists':
    case 'email_taken': {
      if (d.role === 'ADMIN') {
        return 'Этот email уже занят аккаунтом администратора. Укажите другой адрес.';
      }
      if (d.role === 'PLAYER') {
        return 'Этот email уже зарегистрирован как игрок. Укажите другой адрес.';
      }
      if (d.active === false) {
        return 'Этот email уже занят заблокированным ведущим. Найдите его в списке ниже и нажмите «Разблокировать».';
      }
      if (d.role === 'HOST') {
        return 'Этот email уже занят другим ведущим. Укажите другой адрес или отредактируйте существующего в списке ниже.';
      }
      return 'Пользователь с таким email уже существует.';
    }
    case 'missing':
    case 'missing_email':
      return 'Укажите email ведущего.';
    case 'missing_password':
      return 'Укажите пароль (от 8 до 128 символов).';
    case 'bad_email':
      return 'Некорректный email. Пример: host@example.com';
    case 'weak_password':
      return 'Пароль должен содержать от 8 до 128 символов.';
    case 'bad_expires':
      return 'Некорректная дата окончания действия аккаунта.';
    case 'bad_field':
      return `Слишком длинное значение в поле «${d.label || d.field || 'поле'}» (максимум ${d.max || '?'} символов).`;
    case 'not_a_host':
      return 'Редактировать можно только аккаунты ведущих.';
    case 'unauthorized':
      return 'Сессия истекла — войдите заново.';
    case 'not_found':
      return 'Аккаунт не найден — возможно, он уже удалён.';
    default:
      return 'Не удалось сохранить изменения. Попробуйте ещё раз.';
  }
}

function HostsTab() {
  const [hosts, setHosts] = useState<Host[]>([]);
  const [form, setForm] = useState({
    email: '', password: '', firstName: '', lastName: '',
    expiresAt: '', description: '', phone: '', address: ''
  });
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [editing, setEditing] = useState<Host | null>(null);
  const [editForm, setEditForm] = useState({
    email: '', password: '', firstName: '', lastName: '',
    expiresAt: '', description: '', phone: '', address: ''
  });

  const load = () =>
    api<Host[]>('/api/admin/hosts').then(setHosts).catch(() => (location.href = '/'));

  useEffect(() => { load(); }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setMsg('');
    setErrMsg('');
    try {
      await api('/api/admin/hosts', {
        method: 'POST',
        body: JSON.stringify({
          email: form.email,
          password: form.password,
          firstName: form.firstName || null,
          lastName: form.lastName || null,
          expiresAt: form.expiresAt || null,
          description: form.description || null,
          phone: form.phone || null,
          address: form.address || null
        })
      });
      setForm({
        email: '', password: '', firstName: '', lastName: '',
        expiresAt: '', description: '', phone: '', address: ''
      });
      setMsg('Ведущий создан');
      load();
    } catch (e: any) {
      setErrMsg(hostErrorMessage(e));
    }
  }

  async function toggle(id: string) {
    setErrMsg('');
    try {
      await api(`/api/admin/hosts/${id}/toggle`, { method: 'POST' });
      load();
    } catch (e: any) {
      setErrMsg(hostErrorMessage(e));
    }
  }

  async function remove(id: string, email: string) {
    if (!confirm(`Удалить аккаунт «${email}»?\nЕсли у него есть сессии или платежи — он будет деактивирован.`)) return;
    setErrMsg('');
    try {
      const r = await api<any>(`/api/admin/hosts/${id}`, { method: 'DELETE' });
      setMsg(r?.softDeleted ? 'Аккаунт деактивирован (есть связанные данные)' : 'Аккаунт удалён');
      load();
    } catch (e: any) {
      setErrMsg(hostErrorMessage(e));
    }
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setMsg('');
    setErrMsg('');
    try {
      await api(`/api/admin/hosts/${editing.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          email: editForm.email,
          password: editForm.password || undefined,
          firstName: editForm.firstName || null,
          lastName: editForm.lastName || null,
          expiresAt: editForm.expiresAt || null,
          description: editForm.description || null,
          phone: editForm.phone || null,
          address: editForm.address || null
        })
      });
      setEditing(null);
      setMsg('Сохранено');
      load();
    } catch (e: any) {
      setErrMsg(hostErrorMessage(e));
    }
  }

  return (
    <>
      <Card>
        <h2 className="text-2xl mb-4">Создать ведущего</h2>
        <form onSubmit={create} className="space-y-3">
          <Input placeholder="Email" value={form.email} onChange={(e: any) => setForm({ ...form, email: e.target.value })} required />
          <Input type="password" placeholder="Пароль" value={form.password} onChange={(e: any) => setForm({ ...form, password: e.target.value })} required />
          <div className="grid grid-cols-2 gap-3">
            <Input placeholder="Имя" value={form.firstName} onChange={(e: any) => setForm({ ...form, firstName: e.target.value })} />
            <Input placeholder="Фамилия" value={form.lastName} onChange={(e: any) => setForm({ ...form, lastName: e.target.value })} />
          </div>
          <div>
  <label className="block text-xs text-muted mb-1">Срок действия</label>
  <select
    value={form.expiresAt}
    onChange={(e: any) => setForm({ ...form, expiresAt: e.target.value })}
    className="w-full bg-panel border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-accent"
  >
    <option value="">Бессрочно</option>
    <option value={addMonths(1)}>1 месяц</option>
    <option value={addMonths(3)}>3 месяца</option>
    <option value={addMonths(6)}>6 месяцев</option>
    <option value={addMonths(12)}>1 год</option>
  </select>
  {form.expiresAt && (
    <div className="text-xs text-muted mt-1">
      Аккаунт будет активен до <b className="text-text">{new Date(form.expiresAt).toLocaleDateString('ru')}</b>
    </div>
  )}
</div>
          <Input placeholder="Описание (для какого заведения)" value={form.description} onChange={(e: any) => setForm({ ...form, description: e.target.value })} />
          <Input placeholder="Телефон" value={form.phone} onChange={(e: any) => setForm({ ...form, phone: e.target.value })} />
          <Input placeholder="Адрес" value={form.address} onChange={(e: any) => setForm({ ...form, address: e.target.value })} />
          <PrimaryBtn type="submit">Создать</PrimaryBtn>
          {msg && <div className="text-sm text-green-400">{msg}</div>}
          {errMsg && (
            <div className="text-sm text-red-400 border border-red-500/30 bg-red-500/10 rounded-lg px-3 py-2">
              {errMsg}
            </div>
          )}
        </form>
      </Card>

      <Card>
        <h2 className="text-2xl mb-4">Ведущие ({hosts.length})</h2>
        <div className="space-y-2">
          {hosts.map(h => {
            const expired = h.expiresAt && new Date(h.expiresAt) < new Date();
            const name = [h.firstName, h.lastName].filter(Boolean).join(' ');
            return (
              <div key={h.id} className="border border-line rounded-lg p-4">
                <div className="flex justify-between items-start gap-4 flex-wrap">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">
                      {h.email}
                      {name && <span className="text-muted ml-2">· {name}</span>}
                    </div>
                    {h.description && <div className="text-sm text-text">{h.description}</div>}
                    {h.phone && (
                      <div className="text-xs text-muted">
                        <i className="fa-solid fa-phone mr-1" /> {h.phone}
                      </div>
                    )}
                    {h.address && (
                      <div className="text-xs text-muted">
                        <i className="fa-solid fa-location-dot mr-1" /> {h.address}
                      </div>
                    )}
                    <div className="text-xs text-muted mt-1">
                      Создан: {new Date(h.createdAt).toLocaleDateString('ru')}
                      {h.expiresAt && (
                        <>
                          {' · '}
                          <span className={expired ? 'text-accent font-medium' : ''}>
                            {expired ? 'Истёк ' : 'Истекает '}
                            {new Date(h.expiresAt).toLocaleDateString('ru')}
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={
                      !h.active ? 'text-accent text-sm'
                      : expired ? 'text-accent text-sm'
                      : 'text-green-400 text-sm'
                    }>
                      {!h.active ? 'заблокирован' : expired ? 'истёк' : 'активен'}
                    </span>
                    <Btn onClick={() => {
                      setEditing(h);
                      setErrMsg('');
                      setMsg('');
                      setEditForm({
                        email: h.email,
                        password: '',
                        firstName: h.firstName || '',
                        lastName: h.lastName || '',
                        expiresAt: h.expiresAt ? h.expiresAt.slice(0, 10) : '',
                        description: h.description || '',
                        phone: h.phone || '',
                        address: h.address || ''
                      });
                    }}>Редактировать</Btn>
                    <Btn onClick={() => toggle(h.id)}>
                      {h.active ? 'Заблокировать' : 'Разблокировать'}
                    </Btn>
                    <Btn onClick={() => remove(h.id, h.email)} className="!bg-red-500/20 !text-red-400">Удалить</Btn>
                  </div>
                </div>
              </div>
            );
          })}
          {!hosts.length && <div className="text-muted text-sm">Пока никого нет</div>}
        </div>
      </Card>

      {editing && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4 overflow-y-auto"
          onClick={(e) => { if (e.target === e.currentTarget) { setEditing(null); setErrMsg(''); } }}
        >
          <div className="bg-panel border border-line rounded-2xl p-6 max-w-lg w-full my-8">
            <div className="flex justify-between items-center mb-4">
              <h3 className="text-xl font-serif">Редактировать ведущего</h3>
              <button onClick={() => { setEditing(null); setErrMsg(''); }} className="text-muted hover:text-text text-2xl leading-none">×</button>
            </div>

            <form onSubmit={saveEdit} className="space-y-3">
              <Input placeholder="Email" value={editForm.email} onChange={(e: any) => setEditForm({ ...editForm, email: e.target.value })} required />
              <Input type="password" placeholder="Новый пароль (оставь пустым, чтобы не менять)" value={editForm.password} onChange={(e: any) => setEditForm({ ...editForm, password: e.target.value })} />
              <div className="grid grid-cols-2 gap-3">
                <Input placeholder="Имя" value={editForm.firstName} onChange={(e: any) => setEditForm({ ...editForm, firstName: e.target.value })} />
                <Input placeholder="Фамилия" value={editForm.lastName} onChange={(e: any) => setEditForm({ ...editForm, lastName: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs text-muted mb-1">Срок действия</label>
                <input
                  type="date"
                  value={editForm.expiresAt}
                  onChange={(e: any) => setEditForm({ ...editForm, expiresAt: e.target.value })}
                  className="w-full bg-panel border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-accent"
                />
                {editForm.expiresAt && (
                  <div className="text-xs text-muted mt-1">
                    Аккаунт будет активен до <b className="text-text">{new Date(editForm.expiresAt).toLocaleDateString('ru')}</b>
                  </div>
                )}
              </div>
              <Input placeholder="Описание (для какого заведения)" value={editForm.description} onChange={(e: any) => setEditForm({ ...editForm, description: e.target.value })} />
              <Input placeholder="Телефон" value={editForm.phone} onChange={(e: any) => setEditForm({ ...editForm, phone: e.target.value })} />
              <Input placeholder="Адрес" value={editForm.address} onChange={(e: any) => setEditForm({ ...editForm, address: e.target.value })} />

              {errMsg && (
                <div className="text-sm text-red-400 border border-red-500/30 bg-red-500/10 rounded-lg px-3 py-2">
                  {errMsg}
                </div>
              )}

              <div className="flex gap-2 justify-end pt-2">
                <Btn type="button" onClick={() => { setEditing(null); setErrMsg(''); }}>Отмена</Btn>
                <PrimaryBtn type="submit">Сохранить</PrimaryBtn>
              </div>
            </form>
          </div>
        </div>
      )}

    </>
  );
}

// ============================================================
// LEADS (заявки партнёров)
// ============================================================

type Lead = {
  id: string;
  name: string;
  phone: string;
  comment: string | null;
  note: string | null;
  source: string;
  status: string;
  createdAt: string;
};

const LEAD_STATUSES: Array<{ value: string; label: string }> = [
  { value: 'new', label: 'Новая' },
  { value: 'contacted', label: 'Связались' },
  { value: 'done', label: 'Закрыта' }
];

function LeadsTab() {
  const [leads, setLeads] = useState<Lead[]>([]);
  const [loading, setLoading] = useState(true);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');

  const load = () =>
    api<Lead[]>('/api/admin/partner-requests')
      .then(list => {
        setLeads(list);
        const n: Record<string, string> = {};
        list.forEach(l => (n[l.id] = l.note || ''));
        setNotes(n);
      })
      .catch(() => setLeads([]))
      .finally(() => setLoading(false));

  useEffect(() => {
    load();
  }, []);

  async function updateLead(id: string, patch: { status?: string; note?: string }) {
    setMsg('');
    try {
      await api(`/api/admin/partner-requests/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch)
      });
      await load();
      setMsg('Заявка обновлена');
    } catch (e: any) {
      setMsg('Ошибка: ' + (e?.message || 'не удалось обновить заявку'));
    }
  }

  async function removeLead(id: string) {
    if (!confirm('Удалить заявку?')) return;
    try {
      await api(`/api/admin/partner-requests/${id}`, { method: 'DELETE' });
      await load();
    } catch (e: any) {
      setMsg('Ошибка: ' + (e?.message || 'не удалось удалить заявку'));
    }
  }

  return (
    <Card>
      <div className="flex justify-between items-center gap-4 mb-4">
        <h2 className="text-2xl">Заявки партнёров</h2>
        {msg && <span className="text-sm text-muted">{msg}</span>}
      </div>
      {loading && <div className="text-muted text-sm">Загрузка…</div>}
      {!loading && leads.length === 0 && (
        <div className="text-muted text-sm">Заявок пока нет</div>
      )}
      <div className="space-y-3">
        {leads.map(l => (
          <div
            key={l.id}
            className="border border-line rounded-lg p-4 flex flex-col gap-3"
          >
            <div className="flex flex-wrap gap-4 justify-between">
              <div className="min-w-0">
                <div className="font-semibold text-text">{l.name}</div>
                <a
                  href={`tel:${l.phone}`}
                  className="text-accent text-sm font-mono hover:underline"
                >
                  {l.phone}
                </a>
                {l.comment && (
                  <div className="text-sm text-muted mt-1 max-w-[640px]">
                    {l.comment}
                  </div>
                )}
              </div>
              <div className="text-right text-xs text-muted">
                <div>{new Date(l.createdAt).toLocaleString('ru')}</div>
                <div className="mt-1 uppercase tracking-wider">{l.status}</div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 items-center">
              <select
                value={l.status}
                onChange={e => updateLead(l.id, { status: e.target.value })}
                className="bg-panel border border-line rounded-lg px-3 py-2 text-sm"
              >
                {LEAD_STATUSES.map(s => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
              <input
                value={notes[l.id] ?? ''}
                onChange={e =>
                  setNotes(n => ({ ...n, [l.id]: e.target.value }))
                }
                placeholder="Заметка менеджера"
                className="flex-1 min-w-[220px] bg-panel border border-line rounded-lg px-3 py-2 text-sm outline-none focus:border-accent"
              />
              <Btn onClick={() => updateLead(l.id, { note: notes[l.id] || '' })}>
                Сохранить
              </Btn>
              <Btn
                onClick={() => removeLead(l.id)}
                className="!bg-red-500/20 !text-red-400"
              >
                Удалить
              </Btn>
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}

// ============================================================
// LOGS (unchanged)
// ============================================================

function LogsTab() {
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [selected, setSelected] = useState<SessionRow | null>(null);
  const [logs, setLogs] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<SessionRow[]>('/api/admin/sessions').then(setSessions).catch(() => {});
  }, []);

  async function openSession(s: SessionRow) {
    setSelected(s);
    setLoading(true);
    try {
      const r = await api<{ session: any; logs: LogRow[] }>(
        `/api/admin/sessions/${s.code}/logs`
      );
      setLogs(r.logs);
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Card>
        <h2 className="text-2xl mb-4">Последние сессии</h2>
        {!sessions.length && <div className="text-muted text-sm">Пока не было сессий</div>}
        <div className="space-y-2">
          {sessions.map(s => (
            <button
              key={s.id}
              onClick={() => openSession(s)}
              className="w-full text-left flex items-center justify-between border border-line rounded-lg p-3 hover:border-accent transition"
            >
              <div>
                <div className="font-mono text-lg text-accent">{s.code}</div>
                <div className="text-xs text-muted">
                  {s.scenario} · {new Date(s.createdAt).toLocaleString('ru')} ·{' '}
                  {s.hostEmail ?? 'host'}
                </div>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="border border-line rounded px-2 py-1">{s.status}</span>
                <span className="text-muted">👥 {s.playersCount}</span>
                <span className="text-muted">📜 {s.logsCount}</span>
              </div>
            </button>
          ))}
        </div>
      </Card>

      {selected && (
        <Card>
          <div className="flex justify-between items-center mb-4">
            <h2 className="text-2xl">
              Лог сессии <span className="font-mono text-accent">{selected.code}</span>
            </h2>
            <Btn onClick={() => setSelected(null)}>Закрыть</Btn>
          </div>
          {loading && <div className="text-muted">Загрузка…</div>}
          {!loading && logs.length === 0 && <div className="text-muted">Событий не найдено</div>}
          {!loading && logs.length > 0 && (
            <div className="space-y-1.5 max-h-[600px] overflow-y-auto pr-2">
              {logs.map(l => {
                const color =
                  l.level === 'error'
                    ? 'text-red-400'
                    : l.level === 'warn'
                    ? 'text-amber-400'
                    : 'text-green-300';
                return (
                  <div key={l.id} className="border border-line rounded-lg p-2.5 text-sm">
                    <div className="flex justify-between items-start gap-4">
                      <div>
                        <span className={color + ' font-mono'}>{l.event}</span>
                        {l.actor && <span className="text-muted"> · {l.actor}</span>}
                      </div>
                      <span className="text-xs text-muted whitespace-nowrap">
                        {new Date(l.createdAt).toLocaleTimeString('ru', { hour12: false })}
                      </span>
                    </div>
                    {l.payload && (
                      <pre className="text-[11px] text-muted mt-1.5 overflow-x-auto whitespace-pre-wrap break-words">
                        {JSON.stringify(l.payload, null, 0)}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </Card>
      )}
    </>
  );
}
function addMonths(months: number): string {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10); // YYYY-MM-DD
}