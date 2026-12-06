import { useId, useRef } from 'react';
import { Btn } from '../../ui';

type FieldKind = 'text' | 'paragraph' | 'round' | 'icon';
export type ScenarioFieldDefinition = { key: string; label: string; kind: FieldKind; optional?: boolean; hint?: string };

export const collectionFields = {
  chapters: [
    { key: 'title', label: 'Название главы', kind: 'text' },
    { key: 'atmosphere', label: 'Описание атмосферы', kind: 'paragraph' },
    { key: 'text', label: 'Текст главы', kind: 'paragraph' },
    { key: 'bg', label: 'Фон главы (ссылка на изображение)', kind: 'text', optional: true },
    { key: 'audioUrl', label: 'Озвучка главы (ссылка на аудио)', kind: 'text', optional: true }
  ],
  suspects: [
    { key: 'name', label: 'Имя', kind: 'text' },
    { key: 'role', label: 'Роль в сюжете', kind: 'text' },
    { key: 'description', label: 'Краткое описание', kind: 'paragraph' },
    { key: 'motive', label: 'Мотив', kind: 'paragraph' },
    { key: 'alibi', label: 'Алиби', kind: 'paragraph' },
    { key: 'secret', label: 'Секрет', kind: 'paragraph', hint: 'Скрыт от игроков до раскрытия сюжета.' },
    { key: 'verdict', label: 'Что выяснилось при допросе', kind: 'paragraph', hint: 'Этот текст показывается при снятии подозрений с персонажа.' },
    { key: 'verdictAudioUrl', label: 'Озвучка допроса (ссылка на аудио)', kind: 'text', optional: true },
    { key: 'icon', label: 'Значок персонажа', kind: 'icon' }
  ],
  clues: [
    { key: 'name', label: 'Название улики', kind: 'text' },
    { key: 'round', label: 'Раунд, в котором появится улика', kind: 'round' },
    { key: 'type', label: 'Вид улики', kind: 'text', hint: 'Например, фото, записка или показание.' },
    { key: 'desc', label: 'Описание улики', kind: 'paragraph' },
    { key: 'audioUrl', label: 'Озвучка улики (ссылка на аудио)', kind: 'text', optional: true },
    { key: 'icon', label: 'Значок улики', kind: 'icon' }
  ]
} satisfies Record<string, ScenarioFieldDefinition[]>;

const icons = [
  ['fa-book', 'Книга'], ['fa-book-open', 'Открытая книга'], ['fa-briefcase', 'Портфель'],
  ['fa-burst', 'Вспышка'], ['fa-car-side', 'Автомобиль'], ['fa-champagne-glasses', 'Бокалы'],
  ['fa-chess-rook', 'Шахматная ладья'], ['fa-clapperboard', 'Кинохлопушка'], ['fa-clock', 'Часы'],
  ['fa-comment', 'Реплика'], ['fa-envelope-open-text', 'Письмо'], ['fa-file-contract', 'Договор'],
  ['fa-file-lines', 'Документ'], ['fa-fingerprint', 'Отпечаток'], ['fa-fire-burner', 'Плита'],
  ['fa-flask', 'Колба'], ['fa-gem', 'Драгоценность'], ['fa-id-badge', 'Пропуск'],
  ['fa-key', 'Ключ'], ['fa-lightbulb', 'Лампочка'], ['fa-magnifying-glass-dollar', 'Деньги под лупой'],
  ['fa-masks-theater', 'Театральные маски'], ['fa-mitten', 'Перчатка'], ['fa-mobile-screen', 'Телефон'],
  ['fa-newspaper', 'Газета'], ['fa-note-sticky', 'Записка'], ['fa-paintbrush', 'Кисть'],
  ['fa-pen', 'Ручка'], ['fa-pen-nib', 'Перо'], ['fa-plane', 'Самолёт'], ['fa-plate-wheat', 'Тарелка'],
  ['fa-sack-dollar', 'Мешок денег'], ['fa-shirt', 'Рубашка'], ['fa-shoe-prints', 'Следы'],
  ['fa-star', 'Звезда'], ['fa-utensils', 'Столовые приборы'], ['fa-video', 'Камера'],
  ['fa-wine-glass', 'Бокал']
];

const scenarioInput = 'w-full min-w-0 bg-panel border border-line rounded-lg px-3 py-2.5 text-text text-base outline-none focus:border-accent';
// Built-in stories use four rounds. Custom games have their own settings.
const clueRounds = [1, 2, 3, 4];

function IconPicker({ label, value, onChange }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);
  const trigger = useRef<HTMLElement>(null);
  const current = icons.find(([key]) => key === value);
  const options = [['', 'Не выбран'], ...icons];
  if (value && !current) options.splice(1, 0, [value, 'Текущий значок']);

  function close() {
    if (disclosure.current) disclosure.current.open = false;
    trigger.current?.focus();
  }

  return (
    <details ref={disclosure} className="scenario-icon-picker w-full max-w-[19rem]"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
      }}
      onKeyDown={event => {
        if (event.key === 'Escape' && event.currentTarget.open) {
          event.preventDefault();
          close();
        }
      }}>
      <summary ref={trigger} aria-label={`Выбрать: ${label}`}
        className="flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 hover:bg-panel2 focus-visible:border-accent">
        <i className={`fa-solid ${value || 'fa-ban'} w-5 shrink-0 text-center text-accent`} aria-hidden="true" />
        <span className="flex-1">{current?.[1] ?? (value ? 'Текущий значок' : 'Не выбран')}</span>
        <i className="scenario-icon-chevron fa-solid fa-chevron-down text-xs text-muted" aria-hidden="true" />
      </summary>
      <ul className="mt-1 max-h-56 space-y-0.5 overflow-y-auto rounded-lg border border-line bg-panel p-1">
        {options.map(([key, name]) => (
          <li key={key}>
            <button type="button" aria-pressed={value === key}
              className={`flex min-h-9 w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-panel2 focus-visible:outline focus-visible:outline-accent ${value === key ? 'bg-panel2' : ''}`}
              onClick={() => { onChange(key); close(); }}>
              <i className={`fa-solid ${key || 'fa-ban'} w-5 shrink-0 text-center text-accent`} aria-hidden="true" />
              <span className="flex-1">{name}</span>
              {value === key && <i className="fa-solid fa-check text-xs text-accent" aria-hidden="true" />}
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function ScenarioField({ field, value, onChange }: {
  field: ScenarioFieldDefinition;
  value: unknown;
  onChange: (value: string | number) => void;
}) {
  const inputId = useId();
  const text = typeof value === 'string' ? value : '';
  const round = typeof value === 'number' ? value : '';
  return (
    <div className="min-w-0">
      {field.kind === 'icon'
        ? <p className="mb-1.5 font-medium">{field.label}</p>
        : <label htmlFor={inputId} className="block mb-1.5 font-medium">{field.label}</label>}
      {field.kind === 'paragraph' && (
        <div className="scenario-grow-text">
          <span className={scenarioInput} aria-hidden="true">{text + '\u200b'}</span>
          <textarea id={inputId} className={scenarioInput} rows={2} value={text} onChange={event => onChange(event.target.value)} />
        </div>
      )}
      {field.kind === 'text' && (
        <input id={inputId} className={scenarioInput} value={text} onChange={event => onChange(event.target.value)} />
      )}
      {field.kind === 'round' && (
        <select id={inputId} className={`${scenarioInput} max-w-48`} value={round}
          onChange={event => onChange(Number(event.target.value))}>
          <option value="" disabled>Выберите раунд</option>
          {round !== '' && !clueRounds.includes(round) && <option value={round}>Раунд {round} (текущее значение)</option>}
          {clueRounds.map(number => <option key={number} value={number}>Раунд {number}</option>)}
        </select>
      )}
      {field.kind === 'icon' && (
        <IconPicker label={field.label} value={text} onChange={onChange} />
      )}
      {(field.optional || field.hint) && <small className="block mt-1 text-muted">{field.hint ?? 'Необязательно'}</small>}
    </div>
  );
}

export type Character = { id: string; name: string; role?: string; isGuilty?: boolean };

function CharacterSelect({ characters, label, value, onChange }: {
  characters: Character[];
  label: string;
  value: string;
  onChange: (id: string) => void;
}) {
  return (
    <select aria-label={label} className={scenarioInput} value={value} onChange={event => onChange(event.target.value)}>
      <option value="" disabled>Выберите персонажа</option>
      {value && !characters.some(character => character.id === value) && (
        <option value={value} disabled>Персонаж недоступен</option>
      )}
      {characters.map((character, i) => (
        <option key={character.id} value={character.id}>
          {character.name || `Персонаж ${i + 1}`}{character.role ? ` — ${character.role}` : ''}
        </option>
      ))}
    </select>
  );
}

export function EndingCharacters({ characters, killer, order, onKiller, onOrder }: {
  characters: Character[];
  killer: string;
  order: string[];
  onKiller: (id: string) => void;
  onOrder: (order: string[]) => void;
}) {
  const eligible = characters.filter(character => character.id && character.id !== killer);
  const next = eligible.find(character => !order.includes(character.id));

  function move(index: number, offset: number) {
    const reordered = [...order];
    [reordered[index], reordered[index + offset]] = [reordered[index + offset], reordered[index]];
    onOrder(reordered);
  }

  return (
    <div className="space-y-4">
      <div>
        <p className="mb-1.5 font-medium">Виновник</p>
        <CharacterSelect characters={characters.filter(character => character.id)} label="Виновник" value={killer} onChange={onKiller} />
        <p className="mt-1 text-sm text-muted">Виновник не может быть в списке снятия подозрений.</p>
      </div>
      <div className="space-y-2">
        <p className="font-medium">Порядок снятия подозрений</p>
        <p className="text-sm text-muted">Объяснение и озвучка берутся из карточки выбранного персонажа.</p>
        {order.length === 0 && <p className="text-sm text-muted">Порядок не задан.</p>}
        {order.map((id, index) => (
          <div className="flex items-center gap-2" key={index}>
            <span className="text-muted shrink-0">{index + 1}.</span>
            <div className="min-w-0 flex-1">
              <CharacterSelect
                characters={eligible.filter(character => character.id === id || !order.includes(character.id))}
                label={`Кого снять с подозрения, позиция ${index + 1}`}
                value={id}
                onChange={value => onOrder(order.map((item, i) => i === index ? value : item))}
              />
            </div>
            <button type="button" className="px-2 py-2 disabled:opacity-30" aria-label="Поднять в списке" disabled={index === 0} onClick={() => move(index, -1)}>↑</button>
            <button type="button" className="px-2 py-2 disabled:opacity-30" aria-label="Опустить в списке" disabled={index === order.length - 1} onClick={() => move(index, 1)}>↓</button>
            <button type="button" className="px-2 py-2 text-red-400" aria-label="Убрать из порядка снятия подозрений" onClick={() => onOrder(order.filter((_, i) => index !== i))}>×</button>
          </div>
        ))}
        {next && <Btn onClick={() => onOrder([...order, next.id])}>Добавить в порядок</Btn>}
      </div>
    </div>
  );
}
