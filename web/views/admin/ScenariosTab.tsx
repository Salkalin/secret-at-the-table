// web/views/admin/ScenariosTab.tsx
import { useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { Card, Btn, PrimaryBtn } from '../../ui';
import { ScenarioEditor } from './ScenarioEditor';
import { validateScenario } from '../../../shared/scenario-validation';

type ScenarioListItem = {
  id: string;
  title: string;
  description: string;
  icon: string;
  hasEdit: boolean;
  updatedAt: string | null;
};

export function ScenariosTab() {
  const [list, setList] = useState<ScenarioListItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [scenario, setScenario] = useState<any>(null);
  const [originalSnapshot, setOriginalSnapshot] = useState<string | null>(null);
  const [hasEdit, setHasEdit] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetVersion, setResetVersion] = useState(0);
  const [opening, setOpening] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [msg, setMsg] = useState('');
  const [saveError, setSaveError] = useState('');
  const [pendingSelect, setPendingSelect] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [history, setHistory] = useState<any[]>([]);

  const dirty = useMemo(() => {
    if (!scenario || !originalSnapshot) return false;
    return JSON.stringify(scenario) !== originalSnapshot;
  }, [scenario, originalSnapshot]);

  useEffect(() => {
    if (!dirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty]);

  async function loadList() {
    try {
      setList(await api<ScenarioListItem[]>('/api/admin/scenarios'));
      setLoadError('');
    } catch {
      setLoadError('Не удалось загрузить список сценариев.');
    }
  }
  useEffect(() => {
    loadList();
  }, []);

  async function openScenario(id: string) {
    setOpening(true);
    setMsg('');
    setSaveError('');
    setLoadError('');
    try {
      const r = await api<{ scenario: any; hasEdit: boolean }>(
        `/api/admin/scenarios/${id}`
      );
      const copy = JSON.parse(JSON.stringify(r.scenario));
      setSelectedId(id);
      setScenario(copy);
      setOriginalSnapshot(JSON.stringify(copy));
      setHasEdit(r.hasEdit);
    } catch {
      setLoadError('Не удалось открыть сценарий. Попробуйте ещё раз.');
    } finally {
      setOpening(false);
    }
  }

  function requestOpen(id: string) {
    if (id === selectedId || opening || saving) return;
    if (dirty) {
      setPendingSelect(id);
      return;
    }
    openScenario(id);
  }

  async function save() {
    if (!selectedId || !scenario || saving || opening) return;
    setMsg('');
    // Проверяем сценарий до отправки: сервер отвечает той же валидацией,
    // но так пользователь видит ошибку сразу и не теряет черновик.
    const error = validateScenario(scenario, selectedId);
    setSaveError(error ?? '');
    if (error) return;
    setSaving(true);
    try {
      await api(`/api/admin/scenarios/${selectedId}`, {
        method: 'POST',
        body: JSON.stringify({ data: scenario })
      });
      setOriginalSnapshot(JSON.stringify(scenario));
      setMsg('Сохранено');
      setHasEdit(true);
      loadList();
    } catch (error) {
      setSaveError(
        error instanceof Error && error.message !== 'error'
          ? error.message
          : 'Не удалось сохранить сценарий.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function reset() {
    if (!selectedId || saving || opening) return;
    if (!confirm('Вернуть исходную версию дела? Сохранённые и несохранённые правки этого сценария будут удалены.')) return;
    setSaving(true);
    setSaveError('');
    try {
      await api(`/api/admin/scenarios/${selectedId}`, { method: 'DELETE' });
      const r = await api<{ scenario: any; hasEdit: boolean }>(
        `/api/admin/scenarios/${selectedId}`
      );
      const copy = JSON.parse(JSON.stringify(r.scenario));
      setScenario(copy);
      setOriginalSnapshot(JSON.stringify(copy));
      setHasEdit(false);
      setResetVersion(version => version + 1);
      setMsg('Сброшено');
      loadList();
    } catch {
      setMsg('Не удалось вернуть исходную версию. Откройте сценарий снова, чтобы проверить его состояние.');
    } finally {
      setSaving(false);
    }
  }

  async function downloadTs() {
    if (!selectedId) return;
    const res = await fetch(`/api/admin/scenarios/${selectedId}/flush`, {
      credentials: 'include'
    });
    if (!res.ok) {
      alert('Ошибка: не удалось сгенерировать файл');
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedId}.ts.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function copyJson() {
    if (!scenario) return;
    try {
      await navigator.clipboard.writeText(JSON.stringify(scenario, null, 2));
      setMsg('JSON скопирован в буфер');
    } catch {
      setMsg('Не удалось скопировать');
    }
  }

  async function openHistory() {
    if (!selectedId) return;
    try {
      const list = await api<any[]>(`/api/admin/scenarios/${selectedId}/history`);
      setHistory(list);
      setHistoryOpen(true);
    } catch (e: any) {
      setMsg('Ошибка: ' + (e?.message || 'не удалось загрузить историю'));
    }
  }

  async function restoreHistory(item: any) {
    if (!selectedId || saving || opening) return;
    if (!confirm('Восстановить эту версию сценария?')) return;
    setMsg('');
    setSaveError('');
    try {
      await api(`/api/admin/scenarios/${selectedId}`, {
        method: 'POST',
        body: JSON.stringify({ data: item.data })
      });
      const r = await api<{ scenario: any; hasEdit: boolean }>(
        `/api/admin/scenarios/${selectedId}`
      );
      const copy = JSON.parse(JSON.stringify(r.scenario));
      setScenario(copy);
      setOriginalSnapshot(JSON.stringify(copy));
      setHasEdit(r.hasEdit);
      setHistoryOpen(false);
      setMsg('Версия восстановлена');
      loadList();
    } catch (e: any) {
      setSaveError(
        e instanceof Error && e.message !== 'error'
          ? e.message
          : 'Не удалось восстановить версию.'
      );
    }
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_1fr] gap-5">
      {/* Список */}
      <div className="space-y-2">
        {loadError && (
          <p role="alert" className="text-sm text-accent">
            {loadError}
          </p>
        )}
        {list.map(s => (
          <button
            key={s.id}
            disabled={opening || saving}
            onClick={() => requestOpen(s.id)}
            className={
              'w-full text-left p-4 rounded-xl border transition disabled:opacity-60 ' +
              (selectedId === s.id
                ? 'border-accent bg-panel2'
                : 'border-line bg-panel hover:border-accent/50')
            }
          >
            <div className="flex items-center gap-2 mb-1">
              <i className={`fa-solid ${s.icon} text-accent`} />
              <b className="font-serif text-lg">{s.title}</b>
              {s.hasEdit && (
                <span className="text-[10px] bg-amber-500 text-black px-1.5 rounded">
                  изм.
                </span>
              )}
            </div>
            <div className="text-xs text-muted line-clamp-2">{s.description}</div>
          </button>
        ))}
      </div>

      {/* Редактор */}
      <div>
        {!scenario && (
          <Card>
            <div className="text-muted text-center py-16">
              <i className="fa-solid fa-arrow-left text-2xl mb-3 block" />
              {opening ? 'Открываем сценарий…' : 'Выберите сценарий слева'}
            </div>
          </Card>
        )}

        {scenario && (
          <>
            <div className="flex items-center gap-3 flex-wrap mb-4">
              <h2 className="text-2xl m-0">{scenario.title}</h2>
              {hasEdit && (
                <span className="text-xs text-amber-400">правки в БД</span>
              )}
              {dirty && (
                <span className="text-xs text-sky-400">● не сохранено</span>
              )}
              <div className="ml-auto flex gap-2 flex-wrap">
                <Btn onClick={() => setPreviewOpen(true)} disabled={opening || saving}>
                  Предпросмотр
                </Btn>
                <Btn onClick={openHistory} disabled={opening || saving}>
                  История
                </Btn>
                <Btn
                  onClick={copyJson}
                  disabled={opening || saving}
                  className="!bg-sky-500/20 !text-sky-300"
                >
                  📋 Копировать JSON
                </Btn>
                <Btn
                  onClick={reset}
                  disabled={saving || opening || (!dirty && !hasEdit)}
                  className="!bg-red-500/20 !text-red-400 disabled:opacity-40"
                >
                  Сбросить
                </Btn>
                <PrimaryBtn onClick={save} disabled={saving || opening || !dirty}>
                  {saving ? 'Сохранение…' : 'Сохранить'}
                </PrimaryBtn>
              </div>
            </div>

            <div role="status" className={msg ? 'text-sm text-amber-400 mb-3' : undefined}>
              {msg}
            </div>
            {saveError && (
              <p role="alert" className="mb-3 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-red-200">
                Сценарий не сохранён. {saveError}
              </p>
            )}

            <fieldset disabled={opening || saving} className="min-w-0">
              <ScenarioEditor
                key={`${selectedId}:${resetVersion}`}
                scenario={scenario}
                setScenario={setScenario}
                onDownloadTs={downloadTs}
                onCopyJson={copyJson}
              />
            </fieldset>
          </>
        )}
      </div>

      {/* Модалка несохранённых правок */}
      {pendingSelect && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-panel border border-line rounded-xl p-6 max-w-md w-full">
            <h3 className="text-lg mb-2">Несохранённые правки</h3>
            <p className="text-sm text-muted mb-4">
              В текущем сценарии есть изменения, которые не сохранены. Переключиться
              и потерять их?
            </p>
            <div className="flex gap-2 justify-end">
              <Btn onClick={() => setPendingSelect(null)}>Отмена</Btn>
              <PrimaryBtn
                onClick={() => {
                  const id = pendingSelect;
                  setPendingSelect(null);
                  openScenario(id);
                }}
              >
                Потерять и переключиться
              </PrimaryBtn>
            </div>
          </div>
        </div>
      )}
      {previewOpen && scenario && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-4 overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget) setPreviewOpen(false);
          }}
        >
          <div className="bg-panel border border-line rounded-2xl p-6 max-w-3xl w-full my-8 space-y-4">
            <div className="flex justify-between items-start gap-4">
              <div>
                <h2 className="font-serif text-3xl">{scenario.title}</h2>
                <div className="text-sm text-muted">{scenario.description}</div>
                <div className="text-xs text-muted mt-1">
                  {scenario.crime} · {scenario.victim} · {scenario.location}
                </div>
              </div>
              <Btn onClick={() => setPreviewOpen(false)}>Закрыть</Btn>
            </div>
            <div>
              <h3 className="font-semibold mb-2">Главы ({scenario.chapters?.length || 0})</h3>
              <div className="space-y-2">
                {(scenario.chapters || []).map((ch: any, i: number) => (
                  <div key={i} className="border border-line rounded-lg p-3 text-sm">
                    <b>
                      Раунд {ch.round}: {ch.title || '—'}
                    </b>
                    <div className="text-muted italic">{ch.atmosphere}</div>
                    <div className="mt-1 whitespace-pre-wrap">{ch.text}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="font-semibold mb-2">
                Подозреваемые ({scenario.suspects?.length || 0})
              </h3>
              <div className="grid md:grid-cols-2 gap-2">
                {(scenario.suspects || []).map((s: any) => (
                  <div key={s.id} className="border border-line rounded-lg p-3 text-sm">
                    <b>
                      {s.name} · {s.role}
                    </b>
                    {s.isGuilty && (
                      <span className="ml-2 text-[10px] bg-red-500/20 text-red-300 px-1.5 py-0.5 rounded">
                        убийца
                      </span>
                    )}
                    <div className="text-muted">{s.description}</div>
                    <div>Мотив: {s.motive}</div>
                    <div>Алиби: {s.alibi}</div>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <h3 className="font-semibold mb-2">Улики ({scenario.clues?.length || 0})</h3>
              <div className="space-y-1 text-sm">
                {(scenario.clues || []).map((c: any, i: number) => (
                  <div key={i} className="border border-line rounded-lg p-2">
                    <b>
                      [R{c.round}] {c.name}
                    </b>{' '}
                    <span className="text-muted">{c.desc}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {historyOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/70 flex items-start justify-center p-4 overflow-y-auto"
          onClick={e => {
            if (e.target === e.currentTarget) setHistoryOpen(false);
          }}
        >
          <div className="bg-panel border border-line rounded-2xl p-6 max-w-xl w-full my-8 space-y-3">
            <div className="flex justify-between items-center">
              <h2 className="font-serif text-2xl">История версий</h2>
              <Btn onClick={() => setHistoryOpen(false)}>Закрыть</Btn>
            </div>
            {history.length === 0 && (
              <div className="text-sm text-muted">Сохранённых версий пока нет.</div>
            )}
            {history.map(h => (
              <div
                key={h.id}
                className="border border-line rounded-lg p-3 flex justify-between items-center gap-3"
              >
                <div className="text-sm">
                  <div>{new Date(h.createdAt).toLocaleString('ru')}</div>
                  <div className="text-xs text-muted">
                    {h.data?.title || '—'} · {h.data?.suspects?.length || 0} подозреваемых
                  </div>
                </div>
                <Btn onClick={() => restoreHistory(h)}>Восстановить</Btn>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
