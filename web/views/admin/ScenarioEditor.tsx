// web/views/admin/ScenarioEditor.tsx
import { useEffect, useMemo, useRef, useState } from 'react';
import { Card, Btn, PrimaryBtn } from '../../ui';
import { minStoryChapters, storyClueRounds, validateScenario } from '../../../shared/scenario-validation';
import { collectionFields, EndingCharacters, ScenarioField, type Character, type ScenarioFieldDefinition } from './scenarioFields';
import './ScenarioEditor.css';

type AdvancedTab = 'code' | 'files' | 'export';

const ADVANCED_TABS: { id: AdvancedTab; label: string }[] = [
  { id: 'code', label: 'Код (JSON)' },
  { id: 'files', label: 'Текстовые файлы' },
  { id: 'export', label: 'Скачать сценарий' }
];

const OVERVIEW_FIELDS: (ScenarioFieldDefinition & { wide?: boolean })[] = [
  { key: 'title', label: 'Название', kind: 'text', wide: true },
  { key: 'description', label: 'Краткое описание', kind: 'paragraph', wide: true },
  { key: 'crime', label: 'Вид преступления', kind: 'text' },
  { key: 'victim', label: 'Жертва', kind: 'text' },
  { key: 'location', label: 'Место действия', kind: 'text', wide: true }
];

const COLLECTION_SECTIONS = [
  { id: 'chapters', label: 'Главы' },
  { id: 'suspects', label: 'Подозреваемые' },
  { id: 'clues', label: 'Улики' }
] as const;
const SCENARIO_SECTIONS = [
  { id: 'overview', label: 'О деле' }, ...COLLECTION_SECTIONS,
  { id: 'ending', label: 'Развязка' }, { id: 'presentation', label: 'Оформление' }
];

type Collection = keyof typeof collectionFields;

const COLLECTION_LABELS: Record<Collection, (item: any, i: number) => string> = {
  chapters: (c, i) => `Глава ${i + 1} — ${c.title || 'Без названия'}`,
  suspects: (s, i) =>
    `${s.name || `Персонаж ${i + 1}`}${s.role ? ' — ' + s.role : ''}`,
  clues: c =>
    `${c.name || 'Улика без названия'} · ${c.round ? `раунд ${c.round}` : 'раунд не указан'}${c.type ? ' · ' + c.type : ''}`
};

// ============================================================
// ROOT
// ============================================================

export function ScenarioEditor({
  scenario,
  setScenario,
  onDownloadTs,
  onCopyJson
}: {
  scenario: any;
  setScenario: (v: any) => void;
  onDownloadTs: () => void;
  onCopyJson: () => void;
}) {
  const [advancedTab, setAdvancedTab] = useState<AdvancedTab>('code');
  const advancedDialog = useRef<HTMLDialogElement>(null);
  const characters: Character[] = Array.isArray(scenario.suspects) ? scenario.suspects : [];
  const killer = scenario.killerId ?? characters.find(character => character.isGuilty)?.id ?? '';
  const order: string[] = Array.isArray(scenario.eliminationOrder) ? scenario.eliminationOrder : [];

  function setField(key: string, value: unknown) {
    setScenario({ ...scenario, [key]: value });
  }

  function setKiller(id: string) {
    if (id === killer) return;
    const nextOrder = order.filter(characterId => characterId !== id);
    if (nextOrder.length !== order.length && !confirm('Этот персонаж будет убран из порядка снятия подозрений. Продолжить?')) return;
    setScenario({
      ...scenario,
      killerId: id,
      suspects: characters.map(character => character.id === id || character.isGuilty
        ? { ...character, isGuilty: character.id === id }
        : character),
      ...(nextOrder.length !== order.length ? { eliminationOrder: nextOrder } : {})
    });
  }

  function jumpTo(id: string) {
    const section = document.getElementById(`scenario-section-${id}`);
    if (!section) return;
    section.focus({ preventScroll: true });
    section.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start'
    });
  }

  function renderCollection(name: Collection) {
    const items = Array.isArray(scenario[name]) ? scenario[name] : [];
    return <CollectionEditor
      name={name}
      items={items}
      onChange={value => setField(name, value)}
    />;
  }

  return (
    <div className="scenario-editor grid gap-5 md:grid-cols-[10rem_minmax(0,1fr)] items-start min-w-0">
      <nav aria-label="Разделы сценария" className="md:sticky md:top-4 flex flex-wrap md:flex-col gap-1">
        {SCENARIO_SECTIONS.map(section => (
          <button
            type="button"
            key={section.id}
            onClick={() => jumpTo(section.id)}
            className="min-h-11 md:min-h-9 rounded-lg px-3 py-2 text-left text-sm hover:bg-panel2 focus-visible:outline focus-visible:outline-accent"
          >
            {section.label}
          </button>
        ))}
        <button type="button" onClick={() => advancedDialog.current?.showModal()}
          className="mt-2 rounded-lg border border-line bg-panel/40 px-3 py-2 text-left text-sm text-muted hover:bg-panel2 hover:text-text focus-visible:outline focus-visible:outline-accent">
          Для разработчиков
          <span className="block text-xs">JSON и файлы</span>
        </button>
      </nav>
      <div className="space-y-5 min-w-0">
        <EditorSection id="overview" label="О деле">
          <div className="grid gap-4 sm:grid-cols-2">
            {OVERVIEW_FIELDS.map(field => (
              <div key={field.key} className={field.wide ? 'sm:col-span-2 min-w-0' : 'min-w-0'}>
                <ScenarioField field={field} value={scenario[field.key]} onChange={value => setField(field.key, value)} />
              </div>
            ))}
          </div>
        </EditorSection>
        {COLLECTION_SECTIONS.map(section => (
          <EditorSection key={section.id} id={section.id} label={section.label}>
            {renderCollection(section.id)}
          </EditorSection>
        ))}
        <EditorSection id="ending" label="Развязка">
          <div className="space-y-4">
            <EndingCharacters characters={characters} killer={killer} order={order}
              onKiller={setKiller} onOrder={value => setField('eliminationOrder', value)} />
            <ScenarioField field={{ key: 'solution', label: 'Объяснение разгадки', kind: 'paragraph' }}
              value={scenario.solution} onChange={value => setField('solution', value)} />
            <ScenarioField field={{ key: 'solutionAudioUrl', label: 'Озвучка развязки (ссылка на аудио)', kind: 'text', optional: true }}
              value={scenario.solutionAudioUrl} onChange={value => setField('solutionAudioUrl', value)} />
          </div>
        </EditorSection>
        <EditorSection id="presentation" label="Оформление">
          <div className="space-y-4">
            <ScenarioField field={{ key: 'icon', label: 'Значок дела', kind: 'icon' }}
              value={scenario.icon} onChange={value => setField('icon', value)} />
            <ScenarioField field={{ key: 'bg', label: 'Фон дела (ссылка на изображение)', kind: 'text' }}
              value={scenario.bg} onChange={value => setField('bg', value)} />
            <ScenarioField field={{ key: 'rulesAudioUrl', label: 'Озвучка правил (ссылка на аудио)', kind: 'text', optional: true }}
              value={scenario.rulesAudioUrl} onChange={value => setField('rulesAudioUrl', value)} />
          </div>
        </EditorSection>
        <dialog ref={advancedDialog} aria-labelledby="scenario-advanced-title"
          className="scenario-tools m-auto w-[calc(100%-2rem)] max-w-3xl max-h-[85dvh] rounded-xl border border-line bg-panel p-5 text-text">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <h3 id="scenario-advanced-title" className="text-xl">Для разработчиков</h3>
            <Btn onClick={() => advancedDialog.current?.close()}>Закрыть</Btn>
          </div>
          <div className="flex flex-wrap gap-2 mb-4" aria-label="Инструменты сценария" role="group">
            {ADVANCED_TABS.map(t => (
              <button
                key={t.id}
                aria-pressed={advancedTab === t.id}
                onClick={() => setAdvancedTab(t.id)}
                className={'rounded-lg border border-line px-3 py-2 text-sm ' +
                  (advancedTab === t.id ? 'bg-panel2 text-text' : 'bg-panel text-muted hover:bg-panel2')}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div hidden={advancedTab !== 'code'}>
            <CodeTab scenario={scenario} setScenario={setScenario} onCopyJson={onCopyJson} />
          </div>
          <div hidden={advancedTab !== 'files'}>
            <FilesTab scenario={scenario} setScenario={setScenario} />
          </div>
          <div hidden={advancedTab !== 'export'}>
            <ExportTab onDownloadTs={onDownloadTs} />
          </div>
        </dialog>
      </div>
    </div>
  );
}

function EditorSection({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  return (
    <section id={`scenario-section-${id}`} aria-labelledby={`scenario-heading-${id}`} tabIndex={-1}
      className="scroll-mt-4 rounded-xl focus-visible:outline focus-visible:outline-accent min-w-0">
      <Card>
        <h3 id={`scenario-heading-${id}`} className="text-xl mb-4">{label}</h3>
        {children}
      </Card>
    </section>
  );
}

// ============================================================
// COLLECTION EDITOR — аккордеон для chapters/suspects/clues
// ============================================================

function CollectionEditor({
  name,
  items,
  onChange
}: {
  name: Collection;
  items: any[];
  onChange: (v: any[]) => void;
}) {
  const [open, setOpen] = useState<Set<number>>(() => new Set());

  const labelFn = COLLECTION_LABELS[name];
  // The current server applies suspect edits by ID against the original roster.
  const addLabel = name === 'chapters' ? 'Добавить главу' : name === 'clues' ? 'Добавить улику' : null;
  const chapterLimit = name === 'chapters' && items.length >= storyClueRounds.length;
  const minimumChapters = name === 'chapters' && items.length <= minStoryChapters;

  function updateItems(next: any[]) {
    onChange(name === 'chapters' ? next.map((chapter, i) => ({ ...chapter, round: i + 1 })) : next);
  }

  function toggle(i: number) {
    setOpen(s => {
      const ns = new Set(s);
      ns.has(i) ? ns.delete(i) : ns.add(i);
      return ns;
    });
  }

  function move(from: number, dir: -1 | 1) {
    const to = from + dir;
    if (to < 0 || to >= items.length) return;
    const copy = [...items];
    [copy[from], copy[to]] = [copy[to], copy[from]];
    updateItems(copy);
    // при перемещении переносим открытость
    setOpen(s => {
      const ns = new Set<number>();
      s.forEach(i => {
        if (i === from) ns.add(to);
        else if (i === to) ns.add(from);
        else ns.add(i);
      });
      return ns;
    });
  }

  function remove(i: number) {
    const note = name === 'chapters' ? ' Улики останутся в прежних раундах.' : '';
    if (!confirm(`Удалить «${labelFn(items[i], i)}»?${note}`)) return;
    updateItems(items.filter((_, j) => j !== i));
    setOpen(s => {
      const ns = new Set<number>();
      s.forEach(j => {
        if (j < i) ns.add(j);
        else if (j > i) ns.add(j - 1);
      });
      return ns;
    });
  }

  function add() {
    const item = Object.fromEntries(collectionFields[name].map(field => [field.key, field.kind === 'round' ? 1 : '']));
    const next = [...items, item];
    updateItems(next);
    setOpen(s => new Set([...s, next.length - 1]));
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs text-muted">
          {items.length} шт.
        </div>
        {addLabel && !chapterLimit && <Btn onClick={add}>{addLabel}</Btn>}
      </div>
      {name === 'chapters' && (
        <p className="text-sm text-muted">Первые три главы обязательны. Четвёртую можно добавить для финального раунда.</p>
      )}

      {items.length === 0 && (
        <div className="text-xs text-muted border border-dashed border-line rounded-lg p-4 text-center">
          Список пока пуст.
        </div>
      )}

      <div className="space-y-2">
        {items.map((item, i) => {
          const isOpen = open.has(i);
          return (
            <div key={i} className="border border-line rounded-lg overflow-hidden">
              <div className="flex min-h-11 items-center gap-1 pr-2 bg-panel2/40">
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => toggle(i)}
                  className="flex min-h-11 flex-1 items-center gap-2 self-stretch px-3 py-2 text-left min-w-0 hover:bg-panel2/50"
                >
                  <i className={`fa-solid fa-chevron-down w-3 shrink-0 text-center text-xs text-muted transition-transform ${isOpen ? '' : '-rotate-90'}`} aria-hidden="true" />
                  <b className="min-w-0 break-words text-sm">{labelFn(item, i)}</b>
                </button>
                {addLabel && <>
                  <button
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    className="text-xs px-2 py-1 rounded border border-line bg-panel hover:bg-panel2 disabled:opacity-30"
                    title="Вверх"
                  >
                    ↑
                  </button>
                  <button
                    onClick={() => move(i, 1)}
                    disabled={i === items.length - 1}
                    className="text-xs px-2 py-1 rounded border border-line bg-panel hover:bg-panel2 disabled:opacity-30"
                    title="Вниз"
                  >
                    ↓
                  </button>
                  <button
                    onClick={() => remove(i)}
                    disabled={minimumChapters}
                    className="text-xs text-red-400 hover:text-red-300 px-2 disabled:opacity-30"
                    aria-label={`Удалить: ${labelFn(item, i)}`}
                    title={minimumChapters ? 'В деле должно остаться три главы' : 'Удалить'}
                  >
                    ×
                  </button>
                </>}
              </div>
              {isOpen && (
                <div className="space-y-4 p-3">
                  {collectionFields[name].map(field => (
                    <ScenarioField key={field.key} field={field} value={item[field.key]}
                      onChange={value => onChange(items.map((entry, j) => j === i ? { ...entry, [field.key]: value } : entry))} />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

// ============================================================
// CODE TAB
// ============================================================

function CodeTab({
  scenario,
  setScenario,
  onCopyJson
}: {
  scenario: any;
  setScenario: (v: any) => void;
  onCopyJson: () => void;
}) {
  const [draft, setDraft] = useState(() => JSON.stringify(scenario, null, 2));
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!touched) setDraft(JSON.stringify(scenario, null, 2));
  }, [scenario, touched]);

  function format() {
    try {
      setDraft(JSON.stringify(JSON.parse(draft), null, 2));
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }

  function apply() {
    try {
      const parsed = JSON.parse(draft);
      const problem = validateScenario(parsed, scenario.id);
      if (problem) {
        setError(problem);
        return;
      }
      setScenario(parsed);
      setTouched(false);
      setError('');
    } catch (e: any) {
      setError(e.message);
    }
  }

  function resetDraft() {
    setDraft(JSON.stringify(scenario, null, 2));
    setTouched(false);
    setError('');
  }

  return (
    <div className="space-y-3">
      <div className="flex gap-2 flex-wrap items-center">
        <Btn onClick={format}>Форматировать</Btn>
        <PrimaryBtn onClick={apply}>Применить</PrimaryBtn>
        <Btn onClick={resetDraft}>Сбросить к текущему</Btn>
        <Btn onClick={onCopyJson}>Копировать JSON</Btn>
        {touched && (
          <span className="text-xs text-amber-400">есть неприменённые изменения</span>
        )}
      </div>
      {error && (
        <div role="alert" className="text-red-400 text-sm border border-red-500/30 bg-red-500/10 rounded p-2">
          JSON не применён. {error}
        </div>
      )}
      <textarea
        value={draft}
        onChange={e => {
          setDraft(e.target.value);
          setTouched(true);
        }}
        spellCheck={false}
        className="w-full min-h-[500px] bg-panel border border-line rounded-lg p-3 text-xs font-mono outline-none focus:border-accent"
      />
    </div>
  );
}

// ============================================================
// FILES TAB
// ============================================================

function FilesTab({
  scenario,
  setScenario
}: {
  scenario: any;
  setScenario: (v: any) => void;
}) {
  const files: Record<string, string> = scenario._files || {};
  const names = useMemo(() => Object.keys(files).sort(), [files]);
  const [selected, setSelected] = useState<string | null>(names[0] || null);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState('');

  function updateFiles(next: Record<string, string>) {
    setScenario({ ...scenario, _files: next });
  }

  function addFile() {
    const name = newName.trim();
    if (!name) return;
    if (files[name] !== undefined) {
      setError('Файл с таким именем уже есть');
      return;
    }
    if (!/^[a-zA-Z0-9._/-]+$/.test(name)) {
      setError('Только буквы, цифры, точка, дефис, слэш и подчёркивание');
      return;
    }
    updateFiles({ ...files, [name]: '' });
    setSelected(name);
    setNewName('');
    setError('');
  }

  function renameFile(oldName: string) {
    const name = (prompt(`Новое имя для «${oldName}»:`, oldName) || '').trim();
    if (!name || name === oldName) return;
    if (files[name] !== undefined) {
      alert('Имя занято');
      return;
    }
    const next: Record<string, string> = {};
    for (const k of Object.keys(files)) next[k === oldName ? name : k] = files[k];
    updateFiles(next);
    setSelected(name);
  }

  function removeFile(name: string) {
    if (!confirm(`Удалить файл «${name}»?`)) return;
    const next = { ...files };
    delete next[name];
    updateFiles(next);
    if (selected === name) setSelected(null);
  }

  function setContent(name: string, content: string) {
    updateFiles({ ...files, [name]: content });
  }

  return (
    <div className="space-y-3">
      <div className="text-xs text-muted">
        Дополнительные текстовые файлы сценария. Хранятся в <code>_files</code> внутри патча
        и попадут в скачиваемый <code>.ts.txt</code> — при вставке в{' '}
        <code>server/scenarios.ts</code> удали поле, если оно мешает типизации.
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[260px_1fr] gap-4">
        <div className="space-y-2">
          <div className="flex gap-2">
            <input
              value={newName}
              onChange={e => setNewName(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && addFile()}
              placeholder="имя-файла.md"
              className="flex-1 min-w-0 bg-panel border border-line rounded px-2 py-1 text-sm outline-none focus:border-accent"
            />
            <Btn onClick={addFile}>+</Btn>
          </div>
          {error && <div className="text-xs text-red-400">{error}</div>}

          <div className="space-y-1 max-h-[400px] overflow-y-auto">
            {names.length === 0 && (
              <div className="text-xs text-muted">Пока нет файлов</div>
            )}
            {names.map(name => (
              <div
                key={name}
                onClick={() => setSelected(name)}
                className={
                  'flex items-center gap-1 px-2 py-1.5 rounded text-sm cursor-pointer ' +
                  (selected === name
                    ? 'bg-accent/20 border border-accent/60'
                    : 'border border-transparent hover:bg-panel2')
                }
              >
                <span className="flex-1 truncate font-mono text-xs">{name}</span>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    renameFile(name);
                  }}
                  className="text-xs text-muted hover:text-text px-1"
                  title="Переименовать"
                >
                  ✎
                </button>
                <button
                  onClick={e => {
                    e.stopPropagation();
                    removeFile(name);
                  }}
                  className="text-xs text-red-400 hover:text-red-300 px-1"
                  title="Удалить"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        </div>

        <div>
          {selected ? (
            <div className="space-y-2">
              <div className="text-xs text-muted font-mono">{selected}</div>
              <textarea
                value={files[selected] ?? ''}
                onChange={e => setContent(selected, e.target.value)}
                spellCheck={false}
                className="w-full min-h-[400px] bg-panel border border-line rounded-lg p-3 text-xs font-mono outline-none focus:border-accent"
              />
            </div>
          ) : (
            <div className="text-muted text-sm border border-dashed border-line rounded-lg p-8 text-center">
              Выбери файл слева или создай новый
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================
// EXPORT TAB
// ============================================================

function ExportTab({ onDownloadTs }: { onDownloadTs: () => void }) {
  return (
    <div className="space-y-4">
      <div className="border border-line rounded-xl p-4">
        <h3 className="text-lg mb-2">Файл для разработчика</h3>
        <p className="text-sm text-muted mb-3">
          Скачивает сохранённую версию сценария для переноса в исходный код.
        </p>
        <Btn onClick={onDownloadTs}>Скачать сценарий</Btn>
      </div>

    </div>
  );
}
