import { useEffect, useState } from 'react';

const CLUE_ICONS = [
  { v: 'fa-bullhorn', l: 'Объявление' },
  { v: 'fa-fingerprint', l: 'Отпечаток' },
  { v: 'fa-mobile-screen', l: 'Телефон' },
  { v: 'fa-note-sticky', l: 'Записка' },
  { v: 'fa-video', l: 'Видео' },
  { v: 'fa-key', l: 'Ключ' },
  { v: 'fa-flask', l: 'Экспертиза' },
  { v: 'fa-comment', l: 'Показание' }
];

const CLUE_LIBRARY: { t: string; ic: string; frame?: boolean; items: string[] }[] = [
  {
    t: 'Физические улики',
    ic: 'fa-magnifying-glass',
    items: [
      'На кухне нашли окровавленный нож, но он не из этого ресторана.',
      'Под столом в VIP-зоне нашли диктофон с записью.',
      'В мусорке у чёрного хода обнаружен окровавленный фартук.',
      'В кассе не хватает крупной суммы денег.',
      'На месте преступления нашли окурок с помадой.',
      'В холодильнике нашли бутылку с подозрительной жидкостью.',
      'На полу найдена пуговица от дорогого пиджака.',
      'В подсобке нашли разбитый телефон жертвы.',
      'В бокале жертвы обнаружен сильный яд.',
      'На ручке двери кухни остался кровавый отпечаток пальца.'
    ]
  },
  {
    t: 'Свидетели',
    ic: 'fa-eye',
    items: [
      'Охранник видел, как кто-то выходил из кухни в 23:05, но лица не разглядел.',
      'Уборщица слышала громкую ссору за 5 минут до убийства.',
      'Посетитель видел, как кто-то пытался спрятать окровавленную салфетку.',
      'Бармен слышал звон разбитого стекла в подвале.',
      'Кто-то стёр записи с камер видеонаблюдения за последний час.',
      'Соседний дом сообщил, что видел убегающего человека в чёрном.',
      'Официант заметил, что один из гостей не пил и был очень бледным.',
      'Свидетель видел, как кто-то искал что-то на кухне до убийства.',
      'Кто-то пытался подкупить полицию до её приезда.',
      'В туалете нашли окровавленные бумажные полотенца.'
    ]
  },
  {
    t: 'Подставы',
    ic: 'fa-masks-theater',
    frame: true,
    items: [
      'В кармане [Имя] нашли ключ от подсобки.',
      'На камерах видно, как [Имя] выходил из кухни в 23:10.',
      'В шкафчике [Имя] нашли записку с угрозами.',
      'На телефоне жертвы последним был звонок от [Имя].',
      'Под ногтями жертвы нашли кожу, похожую на кожу [Имя].',
      'В бокале [Имя] нашли снотворное.',
      '[Имя] пытался тайно вынести мусор через чёрный ход.',
      'В сумке [Имя] нашли крупную сумму денег.',
      '[Имя] сегодня утром купил билет в один конец.',
      'На месте преступления нашли вещь, принадлежащую [Имя].'
    ]
  },
  {
    t: 'Форс-мажоры',
    ic: 'fa-tornado',
    items: [
      'Отключили свет на 10 минут. Кто-то мог пробраться незамеченным.',
      'В ресторан ворвалась толпа веганов с протестом. Все отвлеклись.',
      'Сработала пожарная сигнализация. Люди бегали в панике.',
      'Шеф внезапно уехал в больницу. Кто-то занял его место.',
      'На кухне случился локальный пожар. Кто-то заметал следы.',
      'В подсобке нашли второй труп. Крыса или кто-то ещё?',
      'Приехал известный ресторатор. Все старались показать себя.',
      'Ограбили кассу. Пропали деньги, но кто это сделал?',
      'Все напитки в баре оказались отравлены. Не повод ли для паники?',
      'Один из гостей оказался полицейским под прикрытием.'
    ]
  },
  {
    t: 'Игра на нервах',
    ic: 'fa-brain',
    items: [
      'Среди вас есть свидетель, который видел всё, но боится говорить.',
      'Убийца оставил на теле жертвы знак, который может понять только один человек.',
      'Вы нашли дневник жертвы, в котором она шантажировала кого-то из вас.',
      'В ресторане есть потайная комната, о которой знал только убийца.',
      'Жертва была должна крупную сумму одному из вас.',
      'На теле жертвы нашли след от укуса.',
      'Один из вас пришёл сюда под чужим именем.',
      'Полиция нашла отпечатки пальцев, но они не совпадают ни с кем из вас.',
      'У жертвы в кармане нашли билет на самолёт на сегодняшний вечер.',
      'На телефоне жертвы осталось неотправленное сообщение с именем.'
    ]
  }
];

export function InjectClueModal({
  onClose,
  onSubmit
}: {
  onClose: () => void;
  onSubmit: (clue: { name: string; desc: string; icon: string; type: string }) => void;
}) {
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [icon, setIcon] = useState('fa-bullhorn');
  const [type, setType] = useState('вброс');

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const valid = desc.trim().length > 0;

  return (
    <div
      className="fixed inset-0 z-40 bg-[rgba(8,4,3,.85)] grid place-items-center p-5 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-w-[560px] w-full bg-[#1a110d] border border-line rounded-[22px] p-7 my-8">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 w-9 h-9 rounded-full border border-line bg-white/[.04] grid place-items-center text-text hover:bg-white/10"
        >
          <i className="fa-solid fa-xmark text-sm" />
        </button>

        <div className="text-[11px] font-bold tracking-[.2em] uppercase text-accent mb-2">
          Только для ведущего
        </div>
        <h2 className="font-serif text-3xl text-text font-semibold mb-4">Вбросить улику</h2>

        <div className="space-y-4">
          <div>
            <label className="block text-[11px] uppercase tracking-wider text-muted mb-1.5">
              Название
            </label>
            <input
              value={name}
              onChange={e => setName(e.target.value.slice(0, 60))}
              placeholder="Окровавленный платок"
              className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent"
            />
          </div>

          <div>
            <label className="block text-[11px] uppercase tracking-wider text-muted mb-1.5">
              Текст улики
            </label>
            <textarea
              value={desc}
              onChange={e => setDesc(e.target.value.slice(0, 300))}
              placeholder="Найден в мусорном баке у чёрного хода. Кровь не человеческая… или человеческая?"
              rows={3}
              className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-muted mb-1.5">
                Иконка
              </label>
              <div className="flex flex-wrap gap-1.5">
                {CLUE_ICONS.map(ic => (
                  <button
                    key={ic.v}
                    onClick={() => setIcon(ic.v)}
                    title={ic.l}
                    className={
                      'w-9 h-9 rounded-lg border grid place-items-center transition ' +
                      (icon === ic.v
                        ? 'border-accent bg-accent/15 text-accent'
                        : 'border-line text-muted hover:border-accent/50')
                    }
                  >
                    <i className={`fa-solid ${ic.v} text-[13px]`} />
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-[11px] uppercase tracking-wider text-muted mb-1.5">
                Тип
              </label>
              <input
                value={type}
                onChange={e => setType(e.target.value.slice(0, 30))}
                placeholder="вброс"
                className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent"
              />
            </div>
          </div>
        </div>

        <div className="flex gap-3 mt-6 flex-wrap">
          <button
            onClick={() => {
              if (!valid) return;
              onSubmit({ name: name.trim() || 'Новая улика', desc: desc.trim(), icon, type: type.trim() || 'вброс' });
            }}
            disabled={!valid}
            className="px-6 py-3 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40"
          >
            <i className="fa-solid fa-bullhorn" />
            Опубликовать
          </button>
          <button
            onClick={onClose}
            className="px-6 py-3 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-[15px]"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// HOST: ПАНЕЛЬ УБИЙЦЫ + КОНСТРУКТОР УЛИК
// ============================================================

export function HostMasterPanel({
  state,
  onInject,
  hidden,
  onToggle
}: {
  state: any;
  onInject: (clue: { name: string; desc: string; icon: string; type: string }) => void;
  hidden: boolean;
  onToggle: () => void;
}) {
  const suspects: any[] = state.scenario?.suspects || [];
  const killerId = state.killerId;
  const killer = suspects.find((s: any) => s.id === killerId);
  const [cat, setCat] = useState(0);
  const [deal, setDeal] = useState<Record<number, number[]>>({});

  const names = suspects.map((s: any) => s.name);
  const activeCat = CLUE_LIBRARY[cat] || CLUE_LIBRARY[0];

  const handFor = (ci: number): number[] => {
    if (deal[ci]) return deal[ci];
    const total = activeCatItems(ci).length;
    const idx = Array.from({ length: Math.min(5, total) }, (_, i) => i);
    return idx;
  };

  const activeCatItems = (ci: number) => (CLUE_LIBRARY[ci] || CLUE_LIBRARY[0]).items;

  const redeal = (ci: number) => {
    const total = activeCatItems(ci).length;
    const pool = Array.from({ length: total }, (_, i) => i);
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    setDeal(d => ({ ...d, [ci]: pool.slice(0, Math.min(5, total)) }));
  };

  const buildClue = (text: string) => {
    if (!text.trim()) return;
    let desc = text;
    if (activeCat.frame) {
      const name = names[Math.floor(Math.random() * Math.max(1, names.length))];
      desc = desc.replace(/\[Имя\]/g, name || 'кого-то');
    }
    onInject({
      name: activeCat.t,
      desc: desc.slice(0, 300),
      icon: activeCat.ic,
      type: activeCat.t.toLowerCase()
    });
  };

  if (hidden) {
    return (
      <div className="rounded-[18px] border border-dashed border-accent/40 p-4 mb-8 flex items-center justify-between gap-4 flex-wrap">
        <span className="text-[13.5px] text-muted flex items-center gap-2.5">
          <i className="fa-solid fa-eye-slash text-accent" />
          Панель ведущего скрыта от зала
        </span>
        <button
          onClick={onToggle}
          className="px-4 py-2 rounded-lg border border-line bg-panel text-muted hover:bg-panel2 text-[13px]"
        >
          <i className="fa-solid fa-eye mr-1.5" />
          Показать
        </button>
      </div>
    );
  }

  return (
    <div
      className="rounded-[18px] border border-[#7a2d1f] p-6 mb-8"
      style={{ background: 'linear-gradient(180deg, rgba(46,17,12,.9), rgba(24,10,8,.94))' }}
    >
      <div className="flex justify-between items-center gap-4 mb-5 flex-wrap">
        <h3 className="font-serif text-[24px] text-text flex items-center gap-3 m-0">
          <i className="fa-solid fa-user-shield text-[#e0603a]" />
          Только для ведущего
        </h3>
        <button
          onClick={onToggle}
          className="px-4 py-2 rounded-lg border border-[#4a2222] text-[#c99] text-[13px] hover:bg-[#2a1212]"
        >
          <i className="fa-solid fa-eye-slash mr-1.5" />
          Скрыть
        </button>
      </div>

      {killer && (
        <div className="mb-6">
          <div className="font-serif text-[clamp(28px,3.4vw,44px)] leading-tight text-text">
            Убийца — <span className="text-[#e0603a]">{killer.name}</span>
          </div>
          <p className="text-[14px] text-[#d8c9c4] mt-2.5 mb-0">
            <b className="text-[#ff8a80] font-semibold">Карточка:</b> {killer.role} · {killer.description}
            <br />
            <b className="text-[#ff8a80] font-semibold">Мотив:</b> {killer.motive} ·{' '}
            <b className="text-[#ff8a80] font-semibold">Алиби:</b> {killer.alibi}
          </p>
        </div>
      )}

      <div className="text-[11px] font-bold tracking-[.2em] uppercase text-[#ff8a80] mb-3">
        <i className="fa-solid fa-bullhorn mr-2" />
        Вбросить улику — нажмите на карточку, она сразу появится у всех
      </div>

      <div className="flex flex-wrap gap-2 mb-4">
        {CLUE_LIBRARY.map((c, i) => (
          <button
            key={c.t}
            onClick={() => setCat(i)}
            className={
              'px-4 py-2 rounded-lg border text-[13px] font-semibold transition ' +
              (cat === i
                ? 'border-[#e0603a] bg-[#2a1212] text-[#ff8a80]'
                : 'border-[#4a2222] text-[#a08a80] hover:border-[#7a2d1f]')
            }
          >
            <i className={`fa-solid ${c.ic} mr-2`} />
            {c.t}
            <span className="ml-2 opacity-60">{c.items.length}</span>
          </button>
        ))}
      </div>

      <div className="flex justify-between items-center mb-3">
        <span className="text-[12px] text-[#a08a80]">
          {activeCat.frame ? 'В текст автоматически подставится имя случайного игрока' : 'Готовые улики этой категории'}
        </span>
        <button
          onClick={() => redeal(cat)}
          className="px-3 py-1.5 rounded-lg border border-[#4a2222] text-[#a08a80] text-[12px] hover:text-[#ff8a80] hover:border-[#7a2d1f]"
        >
          <i className="fa-solid fa-shuffle mr-1.5" />
          Другие
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
        {handFor(cat).map((itemIdx: number) => {
          const text = activeCatItems(cat)[itemIdx];
          return (
            <button
              key={`${cat}-${itemIdx}`}
              onClick={() => buildClue(text)}
              className="text-left p-4 rounded-xl border border-[#4a2222] bg-[#1a0f0b] text-[13.5px] text-[#d8c9c4] leading-snug hover:border-[#e0603a] hover:text-text transition"
            >
              <i className={`fa-solid ${activeCat.ic} text-[#e0603a] mr-2`} />
              {text}
            </button>
          );
        })}
      </div>
    </div>
  );
}
