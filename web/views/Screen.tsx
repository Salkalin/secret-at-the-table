import { useEffect, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { getSocket } from '../socket';
import { useAudio, useAudioButton } from '../audio';
import { ROMAN, GAME_RULES, GAME_NOTE, REVEAL_MARKS, ROUND_SECONDS } from '../landing/data';
import {
  IntroScene,
  Chapter1Scene,
  Chapter2Scene,
  Chapter3Scene,
  FinalScene,
  OlegScene,
  DmitryScene,
  MariaScene,
  ViktorScene,
  ElenaScene
} from '../screens';

import { HtmlScene } from '../screens/HtmlScene';
import { MANOR_INTRO_HTML, MANOR_CH1_HTML, MANOR_CH2_HTML, MANOR_CH3_HTML } from '../screens/manor/html-sources';
import { manorIntroFx, manorCh1Fx, manorCh2Fx } from '../screens/manor/effects';
import { THEATRE_INTRO_HTML, THEATRE_CH1_HTML, THEATRE_CH2_HTML, THEATRE_CH3_HTML } from '../screens/theatre/html-sources';
import { theatreIntroFx, theatreCh1Fx, theatreCh2Fx, theatreCh3Fx } from '../screens/theatre/effects';
import {
  MANOR_RESULT_1_HTML, MANOR_RESULT_2_HTML, MANOR_RESULT_3_HTML, MANOR_RESULT_4_HTML, MANOR_END_HTML
} from '../screens/manor/result-sources';
import { manorResult1Fx, manorResult2Fx, manorResult4Fx, manorEndFx } from '../screens/manor/result-effects';
import {
  THEATRE_RESULT_1_HTML, THEATRE_RESULT_2_HTML, THEATRE_RESULT_3_HTML, THEATRE_RESULT_4_HTML, THEATRE_END_HTML
} from '../screens/theatre/result-sources';
import { theatreResult1Fx, theatreResult2Fx, theatreResult3Fx, theatreResult4Fx, theatreEndFx } from '../screens/theatre/result-effects';
import { UNIVERSAL_FINAL_HTML } from '../screens/final/html-sources';
import { finalFx } from '../screens/final/effects';

const fmt = (s: number) => {
  s = Math.max(0, s);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const pad = (n: number) => String(n).padStart(2, '0');

const initials = (n: string) =>
  n
    .split(' ')
    .map(w => w[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

// ============================================================
// CUSTOM BUILDER
// ============================================================

type CustomSetup = {
  type: string;
  victim: string;
  weapon: string;
  place: string;
  time: string;
  details: string;
};

const PLACES = ['Кухня', 'Бар', 'Зал', 'Улица', 'Туалет', 'Подсобка', 'VIP-зона'];
const CRIME_TYPES = ['Убийство', 'Отравление', 'Кража', 'Похищение', 'Поджог'];

const DEFAULT_SETUP: CustomSetup = {
  type: 'Убийство',
  victim: '',
  weapon: '',
  place: 'Кухня',
  time: '23:00',
  details: ''
};

function CustomBuilderScreen({
  state,
  code,
  joinUrl,
  sock,
  advance,
  busy
}: {
  state: any;
  code: string;
  joinUrl: string;
  sock: any;
  advance: () => void;
  busy: boolean;
}) {
  const isBuild = state.phase === 'build';
  const [copied, setCopied] = useState(false);

  async function copyJoinLink() {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Ссылка для игроков:', joinUrl);
    }
  }

  const [setup, setSetup] = useState<CustomSetup>(() => ({
    ...DEFAULT_SETUP,
    ...(state.customSetup || {})
  }));
  const [totalRounds, setTotalRounds] = useState<number>(state.totalRounds || 3);
  const [roundMinutes, setRoundMinutes] = useState<number>(
    Math.round((state.roundDurationSec || 600) / 60)
  );

  useEffect(() => {
    if (state.customSetup) setSetup({ ...DEFAULT_SETUP, ...state.customSetup });
  }, [JSON.stringify(state.customSetup)]);

  useEffect(() => {
    setTotalRounds(state.totalRounds || 3);
    setRoundMinutes(Math.round((state.roundDurationSec || 600) / 60));
  }, [state.totalRounds, state.roundDurationSec]);

  const cardsCount = state.customCardsCount || 0;
  const totalTeams = (state.teams || []).length;
  const submittedIds: string[] = state.customSubmittedTeamIds || [];
  const ready = !!setup.type && !!setup.victim && !!setup.place;

  function saveSetup(patch: Partial<CustomSetup>) {
    const next = { ...setup, ...patch };
    setSetup(next);
    sock.emit('custom:set-setup', { code, setup: next });
  }

  function saveConfig(patch: { totalRounds?: number; roundDurationSec?: number }) {
    sock.emit('custom:set-config', { code, ...patch });
  }

  if (isBuild) {
    return (
      <div className="min-h-screen p-6 md:p-8 max-w-[900px] mx-auto">
        <div className="text-center mb-8">
          <div className="text-[11px] tracking-[0.25em] uppercase text-accent mb-2">
            Конструктор · Сбор карточек
          </div>
          <h1 className="font-serif text-4xl text-text font-semibold m-0">
            Игроки дают показания
          </h1>
          <p className="text-muted text-[14px] mt-2">
            Раунды: {state.totalRounds} · Время: {Math.round((state.roundDurationSec || 600) / 60)} мин
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1fr_260px] gap-6 items-start">
          <div>
            <div
              className="rounded-[18px] border border-line p-6 mb-6"
              style={{ background: 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))' }}
            >
              <div className="flex justify-between items-baseline mb-4">
                <div className="text-[13px] uppercase tracking-wider text-muted">Прогресс</div>
                <div className="font-serif text-2xl text-text">
                  <b className="text-accent">{cardsCount}</b> / {totalTeams}
                </div>
              </div>
              <div className="h-2 bg-white/5 rounded-full overflow-hidden">
                <div
                  className="h-full bg-accent transition-all duration-500"
                  style={{ width: `${totalTeams > 0 ? (cardsCount / totalTeams) * 100 : 0}%` }}
                />
              </div>
            </div>

            <div className="rounded-[18px] border border-line p-6 mb-6">
              <div className="text-[13px] uppercase tracking-wider text-muted mb-3">Игроки</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(state.teams || []).map((t: any) => {
                  const submitted = submittedIds.includes(t.id);
                  return (
                    <div
                      key={t.id}
                      className="flex items-center justify-between p-3 rounded-xl border border-line bg-white/[.02]"
                    >
                      <div className="min-w-0">
                        <div className="text-text font-semibold truncate">{t.name}</div>
                        <div className="text-[12px] text-muted">
                          {submitted ? 'карточка готова' : 'заполняет…'}
                        </div>
                      </div>
                      <i
                        className={`fa-solid ${
                          submitted ? 'fa-circle-check text-accent' : 'fa-hourglass-half text-muted'
                        } text-lg`}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div
            className="rounded-[18px] border border-line p-5 text-center"
            style={{ background: 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))' }}
          >
            <div className="text-[11px] uppercase tracking-wider text-muted mb-3">
              Подключиться к игре
            </div>
            <div id="qr-container-build" className="mx-auto bg-white p-2 rounded-lg w-fit mb-3" />
            <div className="font-serif text-2xl text-accent tracking-[.2em] mb-2">{code}</div>
            <button
              onClick={copyJoinLink}
              className="text-[11px] px-3 py-1.5 rounded-lg border border-line bg-panel hover:bg-panel2 inline-flex items-center gap-1.5 mb-3"
            >
              <i className={`fa-solid ${copied ? 'fa-check text-green-400' : 'fa-link'}`} />
              {copied ? 'Скопировано' : 'Ссылка для игроков'}
            </button>
            <p className="text-[12px] text-muted leading-snug m-0">
              Наведите камеру на QR и выберите «Я участник»
            </p>
          </div>
        </div>

        <div className="flex justify-center gap-3 flex-wrap">
          <button
            onClick={advance}
            disabled={busy || cardsCount < 2}
            className="px-8 py-4 rounded-xl bg-accent text-white font-bold text-[16px] disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {busy ? 'Запуск…' : `Приступить (${cardsCount})`}
            <i className="fa-solid fa-play ml-2.5" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen p-6 md:p-8 max-w-[1100px] mx-auto">
      <div className="text-center mb-8">
        <div className="text-[11px] tracking-[0.25em] uppercase text-accent mb-2">
          Конструктор · Настройка
        </div>
        <h1 className="font-serif text-4xl text-text font-semibold m-0">Создайте своё дело</h1>
        <p className="text-muted text-[14px] mt-2">
          Заполните обстоятельства, настройте раунды — затем игроки введут карточки со своих телефонов.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_320px] gap-6">
        <div className="space-y-5">
          <div
            className="rounded-[18px] border border-line p-6"
            style={{ background: 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))' }}
          >
            <h2 className="font-serif text-2xl text-text m-0 mb-4">
              <i className="fa-solid fa-scroll text-accent mr-2" />
              Обстоятельства дела
            </h2>

            <div className="mb-4">
              <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">
                Тип преступления
              </label>
              <div className="flex flex-wrap gap-2">
                {CRIME_TYPES.map(v => (
                  <button
                    key={v}
                    onClick={() => saveSetup({ type: v })}
                    className={
                      'px-3.5 py-2 rounded-lg border text-[13px] transition ' +
                      (setup.type === v
                        ? 'border-accent bg-accent/15 text-text'
                        : 'border-line text-muted hover:border-accent/50')
                    }
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">Жертва</label>
                <input
                  value={setup.victim}
                  onChange={e => saveSetup({ victim: e.target.value })}
                  placeholder="Шеф-повар Антон"
                  maxLength={60}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent"
                />
              </div>
              <div>
                <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">Орудие</label>
                <input
                  value={setup.weapon}
                  onChange={e => saveSetup({ weapon: e.target.value })}
                  placeholder="Тяжёлая сковорода"
                  maxLength={60}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">Место</label>
                <div className="flex flex-wrap gap-2">
                  {PLACES.map(v => (
                    <button
                      key={v}
                      onClick={() => saveSetup({ place: v })}
                      className={
                        'px-3 py-1.5 rounded-lg border text-[12.5px] transition ' +
                        (setup.place === v
                          ? 'border-accent bg-accent/15 text-text'
                          : 'border-line text-muted hover:border-accent/50')
                      }
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">Время</label>
                <input
                  value={setup.time}
                  onChange={e => saveSetup({ time: e.target.value })}
                  placeholder="23:00"
                  maxLength={20}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent"
                />
              </div>
            </div>

            <div>
              <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">
                Подробности (необязательно)
              </label>
              <textarea
                value={setup.details}
                onChange={e => saveSetup({ details: e.target.value })}
                placeholder="Тело нашёл уборщик, дверь была заперта изнутри"
                maxLength={200}
                rows={2}
                className="w-full px-3.5 py-2.5 rounded-lg bg-black/30 border border-line text-text text-[14px] outline-none focus:border-accent resize-none"
              />
            </div>
          </div>

          <div
            className="rounded-[18px] border border-line p-6"
            style={{ background: 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))' }}
          >
            <h2 className="font-serif text-2xl text-text m-0 mb-4">
              <i className="fa-solid fa-sliders text-accent mr-2" />
              Параметры игры
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div>
                <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">
                  Количество раундов
                </label>
                <div className="flex gap-2">
                  {[1, 2, 3, 4, 5].map(n => (
                    <button
                      key={n}
                      onClick={() => {
                        setTotalRounds(n);
                        saveConfig({ totalRounds: n });
                      }}
                      className={
                        'flex-1 py-2 rounded-lg border text-[14px] font-semibold transition ' +
                        (totalRounds === n
                          ? 'border-accent bg-accent/15 text-text'
                          : 'border-line text-muted hover:border-accent/50')
                      }
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-[12px] uppercase tracking-wider text-muted mb-2">
                  Время раунда (мин)
                </label>
                <div className="flex gap-2">
                  {[1, 3, 5, 7, 10].map(m => (
                    <button
                      key={m}
                      onClick={() => {
                        setRoundMinutes(m);
                        saveConfig({ roundDurationSec: m * 60 });
                      }}
                      className={
                        'flex-1 py-2 rounded-lg border text-[14px] font-semibold transition ' +
                        (roundMinutes === m
                          ? 'border-accent bg-accent/15 text-text'
                          : 'border-line text-muted hover:border-accent/50')
                      }
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-5">
          <div
            className="rounded-[18px] border border-line p-6 text-center"
            style={{ background: 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))' }}
          >
            <div className="text-[11px] uppercase tracking-wider text-muted mb-3">Код сессии</div>
            <div className="font-serif text-3xl text-accent tracking-[.2em] mb-3">{code}</div>
            <button
              onClick={copyJoinLink}
              className="text-[11px] px-3 py-1.5 rounded-lg border border-line bg-panel hover:bg-panel2 inline-flex items-center gap-1.5 mb-3"
            >
              <i className={`fa-solid ${copied ? 'fa-check text-green-400' : 'fa-link'}`} />
              {copied ? 'Скопировано' : 'Ссылка для игроков'}
            </button>
            <div id="qr-container" className="mx-auto bg-white p-2 rounded-lg w-fit mb-4" />
            <p className="text-[12px] text-muted leading-snug">
              Гости сканируют QR → вводят имя → заполняют карточку.
            </p>
          </div>

          <div
            className="rounded-[18px] border border-line p-5"
            style={{ background: 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))' }}
          >
            <div className="text-[12px] uppercase tracking-wider text-muted mb-2">
              Игроки ({totalTeams}/8)
            </div>
            <div className="flex flex-wrap gap-1.5 mb-4">
              {totalTeams === 0 && (
                <span className="text-[12px] text-muted">Пока никто не подключился</span>
              )}
              {(state.teams || []).map((t: any) => (
                <span
                  key={t.id}
                  className="text-[11px] px-2 py-1 rounded-full bg-white/5 text-[#cdbca8] border border-line"
                >
                  {t.name}
                </span>
              ))}
            </div>

            <button
              onClick={advance}
              disabled={busy || !ready || totalTeams === 0}
              className="w-full py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busy ? 'Переход…' : 'Приступить'}
              <i className="fa-solid fa-arrow-right ml-2" />
            </button>
            {!ready && (
              <p className="text-[11.5px] text-muted mt-2 text-center">
                Заполните тип, жертву и место
              </p>
            )}
            {ready && totalTeams === 0 && (
              <p className="text-[11.5px] text-muted mt-2 text-center">
                Дождитесь хотя бы одного игрока
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CustomRevealScreen({
  state,
  advance,
  busy
}: {
  state: any;
  advance: () => void;
  busy: boolean;
}) {
  const suspects: any[] = state.scenario?.suspects || [];

  return (
    <div className="min-h-screen p-6 md:p-8 max-w-[800px] mx-auto flex flex-col justify-center">
      <div className="text-center mb-8">
        <div className="text-[11px] tracking-[0.25em] uppercase text-accent mb-2">
          Конструктор · Роли
        </div>
        <h1 className="font-serif text-4xl text-text font-semibold m-0">Каждый смотрит свою роль</h1>
        <p className="text-muted text-[14px] mt-3 max-w-[460px] mx-auto">
          Игроки смотрят на телефоны: один из них — убийца. Когда все посмотрели, нажмите
          «Приступить».
        </p>
      </div>

      <div className="rounded-[18px] border border-line p-6 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {suspects.map((s: any) => (
            <div
              key={s.id}
              className="flex items-center gap-3 p-3 rounded-xl border border-line bg-white/[.02]"
            >
              <span className="w-10 h-10 rounded-full border border-line bg-black/30 grid place-items-center text-accent">
                <i className="fa-solid fa-user-secret" />
              </span>
              <div className="min-w-0">
                <div className="text-text font-semibold truncate">{s.name}</div>
                <div className="text-[12px] text-muted">{s.role}</div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-center">
        <button
          onClick={advance}
          disabled={busy}
          className="px-8 py-4 rounded-xl bg-accent text-white font-bold text-[16px] disabled:opacity-40"
        >
          {busy ? 'Запуск…' : 'Приступить'}
          <i className="fa-solid fa-play ml-2.5" />
        </button>
      </div>
    </div>
  );
}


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

function InjectClueModal({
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

function HostMasterPanel({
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

// ============================================================
// CUSTOM: СТОРИ-ЭКРАН ВЕДУЩЕГО (сюжет + кто выбыл)
// ============================================================

function CustomStoryView({ state, advance, goBack, busy }: any) {
  const setup = state.customSetup;
  const suspects: any[] = state.scenario?.suspects || [];
  const eliminatedIds: string[] = state.eliminatedTeamIds || [];

  return (
    <div className="max-w-[780px] mt-2">
      <div className="text-[11px] font-bold tracking-[0.22em] uppercase text-accent mb-3">
        Глава {state.round}
      </div>
      <h1 className="font-serif text-[clamp(40px,5.5vw,64px)] leading-none text-text font-semibold mb-4">
        {setup?.type}. Жертва — {setup?.victim}
      </h1>
      <p className="my-6 pl-7 border-l-2 border-accent text-[18px] leading-[1.75] text-text max-w-[680px]">
        Место — {setup?.place}. Время — {setup?.time}. Орудие — {setup?.weapon}.
        {setup?.details ? ` ${setup.details}` : ''}
      </p>

      {eliminatedIds.length > 0 && (
        <div className="mb-6 p-4 rounded-xl border border-line bg-panel">
          <div className="text-[11px] font-bold tracking-[.2em] uppercase text-muted mb-2">
            Выбыли из расследования
          </div>
          <div className="flex flex-wrap gap-2">
            {eliminatedIds.map(id => {
              const s = suspects.find((x: any) => x.id === id);
              return (
                <span
                  key={id}
                  className="text-[13px] px-3 py-1.5 rounded-full border border-line bg-white/5 text-muted line-through"
                >
                  {s?.name || id}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <div className="flex items-center gap-5 mt-8 flex-wrap">
        <button
          onClick={advance}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
        >
          Приступить к обсуждению <i className="fa-solid fa-arrow-right" />
        </button>
        <button
          onClick={goBack}
          disabled={busy}
          className="px-5 py-3.5 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-sm disabled:opacity-40"
        >
          ← Назад
        </button>
      </div>
    </div>
  );
}

// ============================================================
// CUSTOM: ГОЛОСОВАНИЕ НА ЭКРАНЕ ВЕДУЩЕГО
// ============================================================

function CustomVotingHostView({
  state,
  advance,
  busy,
  votingStartedAt,
  votingDurationSec
}: any) {
  const suspects: any[] = state.scenario?.suspects || [];
  const eliminatedIds: string[] = state.eliminatedTeamIds || [];
  const alive = suspects.filter((s: any) => !eliminatedIds.includes(s.id));
  const teams: any[] = state.teams || [];
  const voters = teams.filter((t: any) => !eliminatedIds.includes(t.id));
  const votedCount = voters.filter((t: any) => t.vote).length;
  const nameOf = (id: string) =>
    teams.find((t: any) => t.id === id)?.name ||
    suspects.find((s: any) => s.id === id)?.name ||
    '—';

  return (
    <div>
      <div className="text-center mb-10">
        <h2 className="font-serif text-[clamp(36px,5vw,56px)] leading-none text-text font-semibold mb-3">
          Голосование
        </h2>
        <p className="text-muted max-w-[560px] mx-auto">
          Каждый игрок выбирает подозреваемого на своём телефоне.
        </p>
        <div className="mt-4 text-2xl font-mono text-accent tabular-nums">
          <VotingCountdown votingStartedAt={votingStartedAt} duration={votingDurationSec || 60} />
        </div>
      </div>

      <div
        className={
          'grid gap-4 mx-auto mb-10 ' +
          (alive.length === 1
            ? 'grid-cols-1 max-w-md'
            : alive.length === 2
            ? 'grid-cols-1 md:grid-cols-2 max-w-2xl'
            : 'md:grid-cols-2 lg:grid-cols-3 max-w-[1200px]')
        }
      >
        {alive.map((s: any) => {
          const votesFor = voters.filter((t: any) => t.vote === s.id).length;
          return (
            <div key={s.id} className="bg-panel border border-line rounded-2xl p-5 flex flex-col">
              <div className="flex items-center gap-3 mb-3">
                <span className="w-12 h-12 rounded-full grid place-items-center bg-panel2 border border-line text-accent text-lg flex-none">
                  <i className={`fa-solid ${s.icon || 'fa-user-secret'}`} />
                </span>
                <div className="min-w-0">
                  <div className="font-serif text-xl text-text leading-tight">{s.name}</div>
                  <div className="text-[10.5px] tracking-wider uppercase text-muted">{s.role}</div>
                </div>
                <span className="ml-auto text-[12px] font-bold text-accent">
                  {votesFor > 0 ? `${votesFor} 🗳`.replace(' 🗳', ' × ') : ''}
                </span>
              </div>
              <div className="text-[13px] text-muted leading-snug mb-3">{s.description}</div>
              <div className="text-[12px] text-muted mt-auto pt-3 border-t border-line/60">
                <div>
                  <span className="text-accent">Мотив:</span> {s.motive}
                </div>
                <div className="mt-1">
                  <span className="text-accent">Алиби:</span> {s.alibi}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="max-w-[420px] mx-auto mb-10">
        <div className="flex justify-between text-[12px] text-muted mb-2.5">
          <span>Проголосовали</span>
          <span>
            <b className="text-text font-medium">{votedCount}</b> из {voters.length}
          </span>
        </div>
        <div className="h-0.5 bg-white/[.08] rounded overflow-hidden">
          <div
            className="h-full bg-accent transition-all duration-500"
            style={{ width: `${(votedCount / Math.max(1, voters.length)) * 100}%` }}
          />
        </div>
        <div className="flex flex-wrap justify-center gap-2 mt-5">
          {voters.map((t: any) => (
            <div
              key={t.id}
              className={
                'px-3 py-1.5 rounded-full border text-[12px] flex items-center gap-2 transition ' +
                (t.vote ? 'border-accent bg-accent/10' : 'border-line')
              }
            >
              <i
                className={`fa-solid ${t.vote ? 'fa-check text-accent' : 'fa-hourglass-half text-muted'} text-[11px]`}
              />
              {t.vote ? `обвиняет ${nameOf(t.vote)}` : t.name}
            </div>
          ))}
        </div>
      </div>

      <div className="flex justify-center">
        <button
          onClick={advance}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
        >
          Подвести итоги <i className="fa-solid fa-gavel" />
        </button>
      </div>
    </div>
  );
}

// ============================================================
// CUSTOM: ИТОГИ РАУНДА НА ЭКРАНЕ ВЕДУЩЕГО
// ============================================================

function CustomResultsHostView({ state, advance, round, totalRounds, busy }: any) {
  const res = state.lastResult || {};
  const suspects: any[] = state.scenario?.suspects || [];
  const teams: any[] = state.teams || [];
  const elimId = res.eliminatedTeamId || res.eliminatedId;
  const elimSuspect = suspects.find((s: any) => s.id === elimId);
  const isLast = round >= totalRounds;

  if (isLast) {
    return (
      <div>
        <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-accent mb-3">
          Вердикт следствия
        </div>
        <h2 className="font-serif text-[clamp(44px,6vw,72px)] leading-none text-text font-semibold mb-10">
          Итоги дела
        </h2>
        <button
          onClick={advance}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
        >
          Финальная разгадка <i className="fa-solid fa-arrow-right" />
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-accent mb-3">
        Вердикт следствия
      </div>
      <h2 className="font-serif text-[clamp(44px,6vw,72px)] leading-none text-text font-semibold mb-10">
        Итоги раунда {round}
      </h2>

      {res.tie ? (
        <div className="bg-panel border border-line rounded-2xl p-8 mb-10 max-w-[720px]">
          <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-muted mb-3">
            Ничья
          </div>
          <p className="m-0 text-[16px] text-text leading-relaxed">
            Голоса разделились — никто не выбывает.
          </p>
        </div>
      ) : elimSuspect ? (
        <EliminatedCard suspect={elimSuspect} />
      ) : null}

      {res.voteCounts && (
        <div className="mb-10 flex flex-wrap gap-2">
          {Object.entries(res.voteCounts).map(([id, n]: any) => {
            const s = suspects.find((x: any) => x.id === id);
            return (
              <span
                key={id}
                className="text-[13px] px-3 py-1.5 rounded-full border border-line bg-panel text-muted"
              >
                {s?.name || id}: <b className="text-accent">{n}</b>
              </span>
            );
          })}
        </div>
      )}

      <button
        onClick={advance}
        disabled={busy}
        className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
      >
        Следующая глава <i className="fa-solid fa-arrow-right" />
      </button>
    </div>
  );
}

// ============================================================
// ГЛАВНЫЙ КОМПОНЕНТ
// ============================================================

export default function Screen() {
  const { code } = useParams();
  const [state, setState] = useState<any>(null);
  const [qr, setQr] = useState('');
  const [busy, setBusy] = useState(false);
  const sock = useRef(getSocket());
  const audio = useAudio();
  const [bgUrl, setBgUrl] = useState<string>('');
  const [injectOpen, setInjectOpen] = useState(false);
  const [masterHidden, setMasterHidden] = useState(false);
  // Ключ ведущего лежит во фрагменте URL (#k=...), поэтому не попадает
  // в HTTP-запросы и логи сервера.
  const hostKey = useRef<string | undefined>(
    new URLSearchParams(location.hash.replace(/^#/, '')).get('k') || undefined
  );
  const [isHost, setIsHost] = useState(Boolean(hostKey.current));


  const trace = (event: string, data?: any) => {
    if (!code) return;
    sock.current.emit('client:trace', { code, event, data });
  };

  useEffect(() => {
    if (!state) return;
    const sc = state.scenario;
    const ch = state.chapter;
    const isManor = sc?.id === 'manor';
    if (isManor) {
      setBgUrl('');
      return;
    }
    const theatreHasScene = sc?.id === 'theatre' && (state.phase === 'intro' || state.phase === 'story');
    if (theatreHasScene) {
      setBgUrl('');
      return;
    }
    const showBg = ['intro', 'story'].includes(state.phase);
    const url = showBg ? ch?.bg || sc?.bg || '' : '';
    setBgUrl(url);
  }, [state?.phase, state?.round, state?.chapter?.bg, state?.scenario?.bg, state?.scenario?.id]);

  const prevPhaseRef = useRef<string | null>(null);
  useEffect(() => {
    if (!state?.phase) return;
    if (prevPhaseRef.current && prevPhaseRef.current !== state.phase) {
      audio.stop();
    }
    prevPhaseRef.current = state.phase;
  }, [state?.phase, audio]);

  useEffect(() => {
    const s = sock.current;
    const join = () => {
      s.emit(
        'screen:join',
        { code, hostKey: hostKey.current },
        (res: any) => {
          if (res?.state) setState(res.state);
          if (typeof res?.isHost === 'boolean') setIsHost(res.isHost);
          if (res?.error) {
            trace('screen_join_failed', { error: res.error });
          }
        }
      );
    };
    join();
    // После обрыва сети Socket.IO переподключается, но комнаты теряются.
    // Повторный join возвращает экран в комнату и восстанавливает таймеры.
    s.on('connect', join);
    const onState = (st: any) => setState(st);
    s.on('state', onState);
    return () => {
      s.off('connect', join);
      s.off('state', onState);
    };
  }, [code]);

  // QR для обычных сценариев
  useEffect(() => {
    if (!state) return;
    if (state.isCustom) return;
    const url = `${location.origin}/play/${code}${state.joinKey ? `?j=${encodeURIComponent(state.joinKey)}` : ""}`;
    QRCode.toDataURL(url, {
      width: 320,
      margin: 1,
      color: { dark: '#1a0f0a', light: '#f3e6cf' }
    }).then(setQr);
  }, [state?.code, code, state?.isCustom, state?.joinKey]);

  // QR для custom-лоби
  useEffect(() => {
    if (!state?.isCustom || state.phase !== 'lobby') return;
    const url = `${location.origin}/play/${code}${state.joinKey ? `?j=${encodeURIComponent(state.joinKey)}` : ""}`;
    QRCode.toDataURL(url, {
      width: 240,
      margin: 1,
      color: { dark: '#1a0f0a', light: '#f3e6cf' }
    }).then(dataUrl => {
      const slot = document.getElementById('qr-container');
      if (slot) {
        slot.innerHTML = `<img src="${dataUrl}" alt="QR" width="240" height="240" />`;
      }
    });
  }, [state?.isCustom, state?.phase, code, state?.joinKey]);

  useEffect(() => {
    if (!state?.isCustom || state.phase !== 'build') return;
    const url = `${location.origin}/play/${code}${state.joinKey ? `?j=${encodeURIComponent(state.joinKey)}` : ""}`;
    QRCode.toDataURL(url, {
      width: 200,
      margin: 1,
      color: { dark: '#1a0f0a', light: '#f3e6cf' }
    }).then(dataUrl => {
      const slot = document.getElementById('qr-container-build');
      if (slot) slot.innerHTML = `<img src="${dataUrl}" alt="QR" width="176" height="176" />`;
    });
  }, [state?.isCustom, state?.phase, code, state?.joinKey]);

  const advance = () => {
    if (busy) return;
    setBusy(true);
    trace('host_advance_click', { phase: state?.phase, round: state?.round });
    sock.current.emit('host:advance', { code }, () => setBusy(false));
  };

  const goBack = () => {
    if (busy) return;
    setBusy(true);
    trace('host_prev_click', { phase: state?.phase, round: state?.round });
    sock.current.emit('host:prev', { code }, (res: any) => {
      setBusy(false);
      if (res?.error === 'no_prev') {
        trace('host_prev_blocked', {});
        alert('Назад уже нельзя');
      }
    });
  };
  const togglePause = () => {
    trace('host_toggle_pause_click', { phase: state?.phase, round: state?.round });
    sock.current.emit('host:toggle-pause', { code }, () => {});
  };

  const reset = () => {
    if (busy) return;
    setBusy(true);
    trace('host_reset_click', { phase: state?.phase });
    sock.current.emit('host:reset', { code }, (res: any) => {
      setBusy(false);
      if (res?.error) alert('Ошибка: ' + res.error);
    });
  };

  if (!state) return <div className="p-10 text-muted">Подключение к сессии…</div>;

  const {
    phase,
    scenario,
    chapter,
    clues,
    teams,
    round,
    totalRounds,
    lastResult,
    roundStartedAt,
    clueTimesSec,
    eliminatedSuspects,
    revealedClueIndices
  } = state;

  const joinUrl = `${location.origin}/play/${code}${
    state.joinKey ? `?j=${encodeURIComponent(state.joinKey)}` : ''
  }`;

  // ===== CUSTOM: конструктор =====
  if (state.isCustom && (phase === 'lobby' || phase === 'build')) {
    return (
      <CustomBuilderScreen
        state={state}
        code={code!}
        joinUrl={joinUrl}
        sock={sock.current}
        advance={advance}
        busy={busy}
      />
    );
  }

  // ===== CUSTOM: показ ролей =====
  if (state.isCustom && phase === 'reveal') {
    return <CustomRevealScreen state={state} advance={advance} busy={busy} />;
  }

  const injectClue = (clue: { name: string; desc: string; icon: string; type: string }) => {
  sock.current.emit('host:inject-clue', { code, clue }, (res: any) => {
    if (res?.error) {
      alert('Не удалось вбросить улику: ' + res.error);
      return;
    }
    setInjectOpen(false);
  });
  };

  const eliminated: string[] = eliminatedSuspects || [];
  const aliveSuspects = scenario.suspects.filter((s: any) => !eliminated.includes(s.id));

  return (
    <div className="min-h-screen p-6 md:p-8 max-w-[1200px] mx-auto">
      {bgUrl && (
        <div
          className="fixed inset-0 -z-20 transition-opacity duration-700"
          style={{
            backgroundImage: `url('${bgUrl}')`,
            backgroundSize: 'cover',
            backgroundPosition: 'center',
            filter: 'brightness(0.25) saturate(0.6)'
          }}
        />
      )}

      {scenario.id === 'dinner' && (
        <>
          {phase === 'intro' && <IntroScene />}
          {phase === 'story' && round === 1 && <Chapter1Scene />}
          {phase === 'story' && round === 2 && <Chapter2Scene />}
          {phase === 'story' && round === 3 && <Chapter3Scene />}
          {phase === 'story' && round >= 4 && <FinalScene />}
          {phase === 'results' && round === 1 && <OlegScene />}
          {phase === 'results' && round === 2 && <DmitryScene />}
          {phase === 'results' && round === 3 && <MariaScene />}
          {phase === 'results' && round >= 4 && <ViktorScene />}
          {phase === 'end' && <ElenaScene />}
        </>
      )}
      {scenario.id === 'manor' && phase === 'intro' && <HtmlScene html={MANOR_INTRO_HTML} effect={manorIntroFx} />}
      {scenario.id === 'manor' && phase === 'story' && round === 1 && <HtmlScene html={MANOR_CH1_HTML} effect={manorCh1Fx} />}
      {scenario.id === 'manor' && phase === 'story' && round === 2 && <HtmlScene html={MANOR_CH2_HTML} effect={manorCh2Fx} />}
      {scenario.id === 'manor' && phase === 'story' && round === 3 && <HtmlScene html={MANOR_CH3_HTML} />}
      {scenario.id === 'manor' && phase === 'story' && round >= 4 && <HtmlScene html={UNIVERSAL_FINAL_HTML} effect={finalFx} />}
      {scenario.id === 'manor' && phase === 'results' && round === 1 && <HtmlScene html={MANOR_RESULT_1_HTML} effect={manorResult1Fx} />}
      {scenario.id === 'manor' && phase === 'results' && round === 2 && <HtmlScene html={MANOR_RESULT_2_HTML} effect={manorResult2Fx} />}
      {scenario.id === 'manor' && phase === 'results' && round === 3 && <HtmlScene html={MANOR_RESULT_3_HTML} />}
      {scenario.id === 'manor' && phase === 'results' && round >= 4 && <HtmlScene html={MANOR_RESULT_4_HTML} effect={manorResult4Fx} />}
      {scenario.id === 'manor' && phase === 'end' && <HtmlScene html={MANOR_END_HTML} effect={manorEndFx} />}

      {scenario.id === 'theatre' && phase === 'intro' && <HtmlScene html={THEATRE_INTRO_HTML} effect={theatreIntroFx} />}
      {scenario.id === 'theatre' && phase === 'story' && round === 1 && <HtmlScene html={THEATRE_CH1_HTML} effect={theatreCh1Fx} />}
      {scenario.id === 'theatre' && phase === 'story' && round === 2 && <HtmlScene html={THEATRE_CH2_HTML} effect={theatreCh2Fx} />}
      {scenario.id === 'theatre' && phase === 'story' && round === 3 && <HtmlScene html={THEATRE_CH3_HTML} effect={theatreCh3Fx} />}
      {scenario.id === 'theatre' && phase === 'story' && round >= 4 && <HtmlScene html={UNIVERSAL_FINAL_HTML} effect={finalFx} />}
      {scenario.id === 'theatre' && phase === 'results' && round === 1 && <HtmlScene html={THEATRE_RESULT_1_HTML} effect={theatreResult1Fx} />}
      {scenario.id === 'theatre' && phase === 'results' && round === 2 && <HtmlScene html={THEATRE_RESULT_2_HTML} effect={theatreResult2Fx} />}
      {scenario.id === 'theatre' && phase === 'results' && round === 3 && <HtmlScene html={THEATRE_RESULT_3_HTML} effect={theatreResult3Fx} />}
      {scenario.id === 'theatre' && phase === 'results' && round >= 4 && <HtmlScene html={THEATRE_RESULT_4_HTML} effect={theatreResult4Fx} />}
      {scenario.id === 'theatre' && phase === 'end' && <HtmlScene html={THEATRE_END_HTML} effect={theatreEndFx} />}

      {!isHost && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full border border-line bg-black/70 text-[11px] text-muted">
          Режим просмотра · управление доступно только ведущему
        </div>
      )}

      <Header
        phase={phase}
        scenario={scenario}
        round={round}
        totalRounds={totalRounds}
        teamsCount={teams.length}
        cluesCount={clues.length}
        customSetup={state.customSetup}
      />
      <div>
        {phase === 'lobby' && (
          <Lobby
            code={code}
            qr={qr}
            teams={teams}
            joinUrl={joinUrl}
            advance={advance}
            goBack={goBack}
            busy={busy}
            sock={sock}
            trace={trace}
          />
        )}
        {phase === 'intro' && (
          state.isDemo ? (
            <DemoIntro scenario={scenario} advance={advance} busy={busy} />
          ) : (
            <Intro scenario={scenario} cluesCount={state.totalClues || 0} advance={advance} goBack={goBack} busy={busy} />
          )
        )}

        {phase === 'story' && (
          state.isDemo ? (
            <DemoStory chapter={chapter} clues={clues} advance={advance} busy={busy} />
          ) : state.isCustom ? (
            <div>
              <HostMasterPanel
                state={state}
                onInject={injectClue}
                hidden={masterHidden}
                onToggle={() => setMasterHidden(v => !v)}
              />
              <CustomStoryView state={state} advance={advance} goBack={goBack} busy={busy} />
            </div>
          ) : (
            <Story chapter={chapter} round={round} advance={advance} goBack={goBack} busy={busy} />
          )
        )}

        {phase === 'discussion' && (
          state.isCustom ? (
            <div>
              <HostMasterPanel
                state={state}
                onInject={injectClue}
                hidden={masterHidden}
                onToggle={() => setMasterHidden(v => !v)}
              />
              <Discussion
                scenario={scenario}
                chapter={chapter}
                clues={clues}
                clueSlots={state.clueSlots || []}
                revealedClueIndices={revealedClueIndices || []}
                round={round}
                roundStartedAt={roundStartedAt}
                roundPausedAt={state.roundPausedAt}
                roundPausedTotalMs={state.roundPausedTotalMs}
                roundDurationSec={state.roundDurationSec}
                clueTimesSec={clueTimesSec || REVEAL_MARKS}
                advance={advance}
                goBack={goBack}
                busy={busy}
                onTogglePause={togglePause}
                onInjectClue={() => setInjectOpen(true)}
              />
            </div>
          ) : (
            <Discussion
              scenario={scenario}
              chapter={chapter}
              clues={clues}
              clueSlots={state.clueSlots || []}
              revealedClueIndices={revealedClueIndices || []}
              round={round}
              roundStartedAt={roundStartedAt}
              roundPausedAt={state.roundPausedAt}
              roundPausedTotalMs={state.roundPausedTotalMs}
              roundDurationSec={state.roundDurationSec}
              clueTimesSec={clueTimesSec || REVEAL_MARKS}
              advance={advance}
              goBack={goBack}
              busy={busy}
              onTogglePause={togglePause}
              onInjectClue={state.isCustom ? () => setInjectOpen(true) : undefined}
            />
          )
        )}

        {phase === 'voting' && state.isCustom ? (
          <CustomVotingHostView
            state={state}
            advance={advance}
            busy={busy}
            votingStartedAt={state.votingStartedAt}
            votingDurationSec={state.votingDurationSec || 60}
          />
        ) : phase === 'voting' && (
          <div>
            <div className="text-center mb-10">
              <h2 className="font-serif text-[clamp(36px,5vw,56px)] leading-none text-text font-semibold mb-3">
                Голосование
              </h2>
              <p className="text-muted max-w-[560px] mx-auto">
                {state.isDemo
                  ? 'Изучите улики. Затем капитаны команд выбирают подозреваемого на своих телефонах.'
                  : <>Капитаны команд выбирают подозреваемого <b>на своих телефонах</b>.</>}
              </p>
              {!state.isDemo && (
                <div className="mt-4 text-2xl font-mono text-accent tabular-nums">
                  <VotingCountdown
                    votingStartedAt={state.votingStartedAt}
                    duration={state.votingDurationSec || 60}
                  />
                </div>
              )}
            </div>

            {state.isDemo ? (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mx-auto mb-10 max-w-[1200px]">
                {(state.clues || []).map((c: any, i: number) => (
                  <div
                    key={i}
                    className="bg-[#f3e6cf] text-[#2a1c14] rounded-lg p-5 flex flex-col min-h-[190px]"
                    style={{ boxShadow: '0 16px 40px -22px rgba(0,0,0,.8)' }}
                  >
                    <div className="flex items-center gap-3 mb-3">
                      <span className="w-8 h-8 rounded-lg bg-[#1d120c] text-[#efe3cc] grid place-items-center">
                        <i className={`fa-solid ${c.icon} text-[13px]`} />
                      </span>
                      <b className="text-[14.5px] font-bold">{c.name}</b>
                    </div>
                    <p className="m-0 flex-1 text-[13px] leading-relaxed">{c.desc}</p>
                    <small className="mt-3 pt-2 border-t border-dashed border-[rgba(42,28,20,.22)] text-[10px] tracking-[.14em] uppercase text-[#8a6a52] font-bold">
                      {c.type}
                    </small>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className={
                  'grid gap-4 mx-auto mb-10 ' +
                  (aliveSuspects.length === 1
                    ? 'grid-cols-1 max-w-md'
                    : aliveSuspects.length === 2
                    ? 'grid-cols-1 md:grid-cols-2 max-w-2xl'
                    : 'md:grid-cols-2 lg:grid-cols-3 max-w-[1200px]')
                }
              >
                {aliveSuspects.map((s: any) => (
                  <div key={s.id} className="bg-panel border border-line rounded-2xl p-5 flex flex-col">
                    <div className="flex items-center gap-3 mb-3">
                      <span className="w-12 h-12 rounded-full grid place-items-center bg-panel2 border border-line text-accent text-lg flex-none">
                        <i className={`fa-solid ${s.icon}`} />
                      </span>
                      <div className="min-w-0">
                        <div className="font-serif text-xl text-text leading-tight">{s.name}</div>
                        <div className="text-[10.5px] tracking-wider uppercase text-muted">{s.role}</div>
                      </div>
                    </div>
                    <div className="text-[13px] text-muted leading-snug mb-3">{s.description}</div>
                    <div className="text-[12px] text-muted mt-auto pt-3 border-t border-line/60">
                      <div>
                        <span className="text-accent">Мотив:</span> {s.motive}
                      </div>
                      <div className="mt-1">
                        <span className="text-accent">Алиби:</span> {s.alibi}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="flex justify-center">
              <button
                onClick={advance}
                disabled={busy}
                className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
              >
                Подвести итоги <i className="fa-solid fa-gavel" />
              </button>
            </div>
          </div>
        )}

        {phase === 'results' && lastResult && state.isCustom && (
          <CustomResultsHostView
            state={state}
            advance={advance}
            round={round}
            totalRounds={totalRounds}
            busy={busy}
          />
        )}

        {phase === 'results' && lastResult && !state.isCustom && (
          <Results
            result={lastResult}
            teams={teams}
            suspects={scenario.suspects}
            eliminated={eliminated}
            eliminationOrder={state.eliminationOrder ?? scenario.eliminationOrder}
            killerId={state.killerId}
            advance={advance}
            round={round}
            totalRounds={totalRounds}
            busy={busy}
          />
        )}

        {phase === 'end' && (
          <EndView
            state={state}
            onReset={reset}
            onShowResults={advance}
            code={code}
            sock={sock}
            trace={trace}
          />
        )}

        {phase === 'results-final' && (
          <ResultsFinal
            teams={teams}
            totalRounds={totalRounds}
            onReset={reset}
            code={code}
            sock={sock}
            trace={trace}
          />
        )}
      </div>

      {injectOpen && phase === 'discussion' && state.isCustom && (
        <InjectClueModal
          onClose={() => setInjectOpen(false)}
          onSubmit={injectClue}
        />
      )}
    </div>
  );
}

// ============================================================
// HEADER
// ============================================================

function Header({
  phase,
  scenario,
  round,
  totalRounds,
  teamsCount,
  cluesCount,
  customSetup
}: any) {
  const title = customSetup?.type
    ? `${customSetup.type} · ${customSetup.victim || 'жертва'}`
    : scenario.title;
  const phaseLabel: Record<string, string> = {
    lobby: 'Лобби',
    build: 'Сбор карточек',
    reveal: 'Роли',
    intro: 'Дело открыто',
    story: 'Глава',
    discussion: 'Обсуждение',
    voting: 'Голосование',
    results: 'Итоги',
    'results-final': 'Итоги расследования',
    end: 'Разгадка'
  };

  return (
    <div className="flex justify-between items-center gap-4 pb-5 mb-8 border-b border-line flex-wrap">
      <div className="flex items-center gap-3.5 flex-wrap">
        <b className="font-serif text-2xl text-text">{scenario.title}</b>
        <span className="w-1 h-1 rounded-full bg-accent" />
        <span className="text-[13px] text-muted">{scenario.location}</span>
      </div>
      <div className="flex gap-2 flex-wrap">
        {phase !== 'lobby' && phase !== 'end' && (
          <span className="px-3.5 py-2 rounded-full border border-line bg-panel text-[11px] font-bold tracking-wider uppercase">
            <i className="fa-solid fa-layer-group text-accent mr-2" />
            Раунд {round} / {totalRounds}
          </span>
        )}
        <span className="px-3.5 py-2 rounded-full border border-accent bg-panel text-[11px] font-bold tracking-wider uppercase">
          {phaseLabel[phase] || phase}
        </span>
        {phase !== 'lobby' && phase !== 'intro' && (
          <span className="px-3.5 py-2 rounded-full border border-line bg-panel text-[11px] font-bold tracking-wider uppercase">
            <i className="fa-solid fa-fingerprint text-accent mr-2" />
            Улики {cluesCount}
          </span>
        )}
        <span className="px-3.5 py-2 rounded-full border border-line bg-panel text-[11px] font-bold tracking-wider uppercase">
          <i className="fa-solid fa-users text-accent mr-2" />
          Команд: {teamsCount}
        </span>
      </div>
    </div>
  );
}

// ============================================================
// LOBBY
// ============================================================

function Lobby({ code, qr, teams, joinUrl, advance, goBack, busy, sock, trace }: any) {
  const [now, setNow] = useState(Date.now());
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  async function copyJoinLink() {
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt('Ссылка для игроков:', joinUrl);
    }
  }

  return (
    <div className="grid md:grid-cols-2 gap-10 lg:gap-16 items-start mt-4">
      <div>
        <div className="text-[11px] font-bold tracking-[.2em] uppercase text-accent mb-3">
          Подключение к сессии
        </div>
        <h1 className="font-serif text-[clamp(40px,5.5vw,64px)] leading-none text-text font-semibold mb-4">
          Сканируйте QR
        </h1>
        <p className="text-[15px] text-muted leading-relaxed max-w-[420px] mb-6">
          Один телефон на стол — это капитан команды. Остальные подключаются к своей
          команде как зрители.
        </p>

        <div className="w-full max-w-[280px] p-3 rounded-2xl bg-[#f3e6cf] border border-line mb-5">
          {qr && <img src={qr} alt="QR" className="block w-full aspect-square rounded" />}
        </div>

        <div className="font-mono text-xl text-text mb-3 flex items-baseline gap-3">
          Код: <b className="text-accent tracking-widest font-medium">{code}</b>
        </div>
        <button
          onClick={copyJoinLink}
          className="mb-6 px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm inline-flex items-center gap-2"
        >
          <i className={`fa-solid ${copied ? 'fa-check text-green-400' : 'fa-link'}`} />
          {copied ? 'Ссылка скопирована' : 'Скопировать ссылку для игроков'}
        </button>

        <ul className="space-y-2.5 mb-8 list-none p-0">
          <li className="flex gap-3 text-[13.5px] text-[#cdbca8] leading-snug">
            <i className="fa-solid fa-camera text-accent mt-1 w-3.5" />
            <span>Наведите камеру телефона на QR или введите код вручную</span>
          </li>
          <li className="flex gap-3 text-[13.5px] text-[#cdbca8] leading-snug">
            <i className="fa-solid fa-user-tie text-accent mt-1 w-3.5" />
            <span>Первый вошедший за столом становится капитаном</span>
          </li>
          <li className="flex gap-3 text-[13.5px] text-[#cdbca8] leading-snug">
            <i className="fa-solid fa-eye text-accent mt-1 w-3.5" />
            <span>Зрители видят улики, но голосует только капитан</span>
          </li>
        </ul>

        <div className="flex gap-3 flex-wrap">
          <button
            onClick={advance}
            disabled={busy || !teams.length}
            className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
          >
            Начать игру <i className="fa-solid fa-play" />
          </button>

          <button
            onClick={() => {
              trace('host_close_click', {});
              sock.current.emit('host:close', { code });
              window.location.href = '/host';
            }}
            className="px-6 py-3.5 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-[15px]"
          >
            ← К выбору дела
          </button>
        </div>
      </div>

      <div className="bg-panel border border-line rounded-2xl p-6 md:p-7">
        <div className="flex justify-between items-center mb-5">
          <h3 className="font-serif text-[26px] text-text flex items-center gap-3 m-0">
            <i className="fa-solid fa-user-group text-accent text-base" />
            Участники
          </h3>
          <span className="text-[11px] font-bold tracking-wider uppercase text-muted flex items-center gap-2">
            <span className="w-1.5 h-1.5 rounded-full bg-green-400 animate-pulse" />
            Ожидание
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="text-left text-[10.5px] tracking-wider uppercase text-muted font-bold pb-3 px-2 border-b border-line">#</th>
                <th className="text-left text-[10.5px] tracking-wider uppercase text-muted font-bold pb-3 px-2 border-b border-line">Команда</th>
                <th className="text-left text-[10.5px] tracking-wider uppercase text-muted font-bold pb-3 px-2 border-b border-line">Капитан</th>
                <th className="text-left text-[10.5px] tracking-wider uppercase text-muted font-bold pb-3 px-2 border-b border-line">Статус</th>
              </tr>
            </thead>
            <tbody>
              {teams.length === 0 && (
                <tr>
                  <td colSpan={4} className="text-center py-10 text-muted text-sm">
                    <i className="fa-solid fa-qrcode block text-2xl text-accent/60 mb-3" />
                    Пока никто не подключился.
                    <br />
                    Ждём первую команду…
                  </td>
                </tr>
              )}
              {teams.map((t: any, i: number) => (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <td className="py-3.5 px-2 font-mono text-muted text-xs">{pad(i + 1)}</td>
                  <td className="py-3.5 px-2">
                    <div className="flex items-center gap-3 text-text font-bold">
                      <span className="w-8 h-8 rounded-full grid place-items-center bg-white/5 border border-accent text-accent font-serif text-sm font-bold">
                        {t.name[0]}
                      </span>
                      {t.name}
                    </div>
                  </td>
                  <td className="py-3.5 px-2 text-text">{t.captainName || '—'}</td>
                  <td className="py-3.5 px-2">
                    {now - (t.joinedAt || 0) < 2500 ? (
                      <span className="inline-flex items-center gap-2 text-xs font-semibold px-2.5 py-1 rounded-full border border-line text-[#d9c49a]">
                        <i className="fa-solid fa-spinner fa-spin" />
                        Входит
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-xs font-semibold px-2.5 py-1 rounded-full border border-green-400/35 text-green-300">
                        <i className="fa-solid fa-circle-check" />
                        Готов
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// INTRO
// ============================================================

function Intro({ scenario, cluesCount, advance, goBack, busy }: any) {
  const audio = useAudioButton(scenario.rulesAudioUrl);
  return (
    <div className="grid md:grid-cols-2 gap-10 lg:gap-16 items-start">
      <div>
        <div className="text-[11px] font-bold tracking-[.2em] uppercase text-accent mb-3">
          Дело № 001 · классический режим
        </div>
        <h1 className="font-serif text-[clamp(44px,5.5vw,72px)] leading-none text-text font-semibold mb-4">
          {scenario.title}
        </h1>
        <p className="text-[16px] text-[#cdbca8] leading-relaxed mb-8">
          {scenario.description}
        </p>

        <dl className="space-y-5 m-0">
          <div>
            <dt className="text-[10.5px] tracking-[.2em] uppercase text-accent font-bold mb-1.5">Преступление</dt>
            <dd className="m-0 text-[15px] text-text">{scenario.crime}</dd>
          </div>
          <div>
            <dt className="text-[10.5px] tracking-[.2em] uppercase text-accent font-bold mb-1.5">Жертва</dt>
            <dd className="m-0 text-[15px] text-text">{scenario.victim}</dd>
          </div>
          <div>
            <dt className="text-[10.5px] tracking-[.2em] uppercase text-accent font-bold mb-1.5">Место</dt>
            <dd className="m-0 text-[15px] text-text">{scenario.location}</dd>
          </div>
          <div>
            <dt className="text-xs uppercase tracking-widest text-accent">Формат</dt>
            <dd className="text-muted">
              4 раунда расследования · {scenario.suspects.length} подозреваемых
              {cluesCount ? ` · ${cluesCount} улик` : ''}
            </dd>
          </div>
        </dl>

        <div className="flex gap-3 mt-10 flex-wrap">
          <button
            onClick={advance}
            disabled={busy}
            className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
          >
            Начать первый раунд <i className="fa-solid fa-arrow-right" />
          </button>
        </div>
      </div>

      <div>
        <div className="flex items-center justify-between gap-4 mb-4 flex-wrap">
          <h3 className="font-serif text-[26px] text-text flex items-center gap-3 m-0">
            <i className="fa-solid fa-scroll text-accent text-base" />
            Правила игры
          </h3>
          {scenario.rulesAudioUrl && (
            <button
              onClick={audio.toggle}
              className="px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm flex items-center gap-2"
            >
              <i className={`fa-solid ${audio.playing ? 'fa-pause' : 'fa-volume-high'}`} />
              {audio.playing ? 'Пауза' : 'Озвучить правила'}
            </button>
          )}
        </div>
        <ol className="list-none p-0 m-0 space-y-2.5">
          {GAME_RULES.map(r => (
            <li
              key={r.n}
              className="flex gap-4 p-4 rounded-xl bg-panel border border-line hover:border-line/80 hover:translate-x-1 transition"
            >
              <span className="flex-none w-8 h-8 rounded-full border border-accent text-accent grid place-items-center text-[11px] font-bold">
                {r.n}
              </span>
              <div>
                <h4 className="text-[14.5px] text-text font-bold m-0 mb-1">{r.title}</h4>
                <p className="text-[13px] text-[#b9a898] leading-snug m-0">{r.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}

// ============================================================
// STORY
// ============================================================

function Story({ chapter, round, advance, goBack, busy }: any) {
  const audio = useAudioButton(chapter?.audioUrl);
  const hasChapter = !!chapter;

  if (!hasChapter) {
    return (
      <div className="w-full mt-6 flex flex-col items-center justify-center text-center">
        <div className="text-[11px] font-bold tracking-[0.22em] uppercase text-accent mb-3">Финал</div>
        <h1 className="font-serif text-[clamp(44px,6vw,72px)] leading-none text-text font-semibold mb-6">
          Последнее слово
        </h1>
        <p className="my-8 text-[18px] leading-[1.75] text-text max-w-[680px]">
          Улики закончились. Каждый оставшийся детектив называет имя убийцы.
          <br />
          Кто угадает — выиграл дело.
        </p>
        <div className="flex items-center justify-center gap-5 mt-8 flex-wrap">
          <button
            onClick={advance}
            disabled={busy}
            className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
          >
            К обсуждению <i className="fa-solid fa-hourglass-start" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[780px] mt-6">
      <div className="text-[11px] font-bold tracking-[0.22em] uppercase text-accent mb-3">
        Глава {ROMAN[round - 1] || round}
      </div>
      <h1 className="font-serif text-[clamp(44px,6vw,72px)] leading-none text-text font-semibold mb-4">
        {chapter.title}
      </h1>
      {chapter.atmosphere && (
        <div className="flex items-center gap-2.5 font-mono text-[12.5px] text-muted mb-8">
          <i className="fa-solid fa-feather-pointed text-accent text-[13px]" />
          <span>{chapter.atmosphere}</span>
        </div>
      )}
      <p className="my-8 pl-7 border-l-2 border-accent text-[18px] leading-[1.75] text-text max-w-[680px]">
        {chapter.text}
      </p>

      {chapter.audioUrl && (
        <div className="mt-6 mb-4 flex gap-3 flex-wrap">
          <button
            onClick={audio.toggle}
            className="px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm flex items-center gap-2"
          >
            <i className={`fa-solid ${audio.playing ? 'fa-pause' : 'fa-volume-high'}`} />
            {audio.playing ? 'Пауза' : 'Озвучить главу'}
          </button>
        </div>
      )}

      <div className="flex items-center gap-5 mt-8 flex-wrap">
        <button
          onClick={advance}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
        >
          Перейти к главе <i className="fa-solid fa-hourglass-start" />
        </button>
        <button
          onClick={goBack}
          disabled={busy}
          className="px-5 py-3.5 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-sm disabled:opacity-40"
        >
          ← Назад
        </button>
      </div>
    </div>
  );
}

// ============================================================
// CLUE AUDIO BUTTON
// ============================================================

function ClueAudioButton({ url }: { url?: string }) {
  const audio = useAudioButton(url);
  if (!url) return null;
  return (
    <button
      onClick={audio.toggle}
      className={
        'ml-auto w-7 h-7 rounded-full grid place-items-center transition ' +
        (audio.playing
          ? 'bg-accent text-[#1d120c]'
          : 'bg-[#1d120c] text-[#efe3cc] hover:bg-[#2a1c14]')
      }
      title={audio.playing ? 'Пауза' : 'Озвучить улику'}
    >
      <i className={`fa-solid ${audio.playing ? 'fa-pause' : 'fa-volume-high'} text-[11px]`} />
    </button>
  );
}

// ============================================================
// DISCUSSION
// ============================================================

function Discussion({
  scenario,
  clues,
  clueSlots,
  revealedClueIndices,
  round,
  roundStartedAt,
  roundPausedAt,
  roundPausedTotalMs,
  roundDurationSec,
  clueTimesSec,
  advance,
  busy,
  onTogglePause,
  onInjectClue
}: any) {
  const [now, setNow] = useState(Date.now());
  const audioGlobal = useAudio();
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const pausedNow = roundPausedAt ? Date.now() - roundPausedAt : 0;
  const elapsed = Math.floor(
    (now - (roundStartedAt || now) - (roundPausedTotalMs || 0) - pausedNow) / 1000
  );
  const isPaused = !!roundPausedAt;
  const duration = roundDurationSec || ROUND_SECONDS;
  const elapsedCapped = Math.min(elapsed, duration);
  const left = Math.max(0, duration - elapsed);

  const revealedById = new Map<number, any>();
  (revealedClueIndices || []).forEach((idx: number, pos: number) => {
    if (clues?.[pos]) revealedById.set(idx, clues[pos]);
  });

  const slots: Array<{ index: number; round: number; timeSec: number }> =
    clueSlots || [];
  const roundSlots = round >= 4 ? slots : slots.filter(x => x.round === round);
  const roundClues = roundSlots.map(x => ({
    ...x,
    c: revealedById.get(x.index) || null
  }));
  const archiveClues =
    round >= 4
      ? []
      : slots
          .filter(x => x.round < round && revealedById.has(x.index))
          .map(x => ({ ...x, c: revealedById.get(x.index) }));

  const nextMark = clueTimesSec.find((t: number) => t > elapsedCapped);

  const playAll = () => {
    const urls = roundClues
      .filter(x => x.c?.audioUrl)
      .map(x => x.c.audioUrl);
    if (urls.length) audioGlobal.playQueue(urls);
  };

  return (
    <div>
      <div
        className={
          'grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center mt-2 mb-8 p-6 md:p-7 rounded-2xl bg-panel border transition ' +
          (left <= 0 ? 'border-accent' : 'border-line')
        }
      >
        <div>
          <span className="inline-flex items-center gap-2 text-[11px] font-bold tracking-wider uppercase px-3 py-1.5 rounded-full border border-line text-text bg-panel">
            <i className="fa-solid fa-hourglass-half text-accent" />
            Совещание детективов
          </span>
          <p className="mt-3.5 mb-0 text-[14px] text-[#b9a898] leading-snug whitespace-nowrap overflow-hidden text-ellipsis">
            {left <= 0
              ? 'Время раунда вышло'
              : isPaused
              ? 'Таймер на паузе'
              : round >= 4
              ? 'Все улики на доске'
              : nextMark
              ? `Следующая улика через ${fmt(nextMark - elapsedCapped)}`
              : 'Все улики на доске'}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <div
            className={
              'font-serif text-[clamp(44px,5.5vw,68px)] leading-none tabular-nums transition ' +
              (left <= 0 ? 'text-accent' : isPaused ? 'text-muted' : 'text-text')
            }
          >
            {fmt(left)}
          </div>
          <button
            onClick={onTogglePause}
            disabled={left <= 0}
            className="w-10 h-10 rounded-full border border-line bg-panel hover:bg-panel2 disabled:opacity-40 transition"
            title={isPaused ? 'Продолжить' : 'Пауза'}
          >
            <i className={`fa-solid ${isPaused ? 'fa-play text-accent' : 'fa-pause'} text-sm`} />
          </button>
        </div>

        <div className="md:col-span-2 relative h-[3px] rounded bg-white/8 my-3">
          <i
            className="absolute left-0 top-0 bottom-0 rounded bg-accent transition-all duration-1000"
            style={{ width: `${(elapsedCapped / duration) * 100}%` }}
          />
          {round < 4 && (
            <div className="absolute inset-0">
              {clueTimesSec.map((t: number, i: number) => (
                <span
                  key={i}
                  className={
                    'absolute top-1/2 w-[11px] h-[11px] -mt-[5.5px] -ml-[5.5px] rounded-full border-1.5 transition ' +
                    (elapsedCapped >= t ? 'bg-accent border-accent' : 'bg-[#1a110d] border-line')
                  }
                  style={{ left: `${(t / duration) * 100}%` }}
                >
                  <em
                    className={
                      'absolute top-4 left-1/2 -translate-x-1/2 not-italic font-mono text-[10.5px] whitespace-nowrap ' +
                      (elapsed >= t ? 'text-text' : 'text-muted')
                    }
                  >
                    {fmt(t)}
                  </em>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="flex justify-between items-baseline gap-4 mb-4 flex-wrap">
        <h3 className="font-serif text-[26px] text-text flex items-center gap-3 m-0">
          <i className="fa-solid fa-thumbtack text-accent text-base" />
          Доска улик
        </h3>
        {roundClues.some((x: any) => x.c?.audioUrl) && (
          <button
            onClick={playAll}
            className="px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm flex items-center gap-2"
          >
            <i className="fa-solid fa-volume-high" />
            Озвучить открытые улики
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {roundClues.map((x: any) => {
          const { c, index, timeSec } = x;
          const revealed = revealedClueIndices.includes(index) && !!c;
          if (revealed) {
            return (
              <div
                key={index}
                className="rounded-lg p-5 text-[#2a1c14] flex flex-col min-h-[190px]"
                style={{
                  background:
                    'repeating-linear-gradient(0deg, transparent 0 31px, rgba(80,50,30,.06) 31px 32px), radial-gradient(ellipse at 20% 0%, #fbf1dd, #f1e4cb 60%)',
                  boxShadow: '0 16px 40px -22px rgba(0,0,0,.8)'
                }}
              >
                <div className="flex items-center gap-3 mb-3">
                  <span className="w-8 h-8 rounded-lg bg-[#1d120c] text-[#efe3cc] grid place-items-center">
                    <i className={`fa-solid ${c.icon} text-[13px]`} />
                  </span>
                  <b className="text-[14.5px] text-[#1d120c] font-bold">{c.name}</b>
                  <ClueAudioButton url={c.audioUrl} />
                </div>
                <p className="m-0 flex-1 font-mono text-[13px] leading-relaxed text-[#3a281c]">{c.desc}</p>
              </div>
            );
          }
          return (
            <div
              key={index}
              className="rounded-lg min-h-[190px] flex flex-col items-center justify-center gap-2.5 text-center p-5 border border-dashed border-line bg-panel/40"
            >
              <i className="fa-solid fa-lock text-accent text-lg opacity-70" />
              <b className="font-mono text-2xl text-text font-medium tabular-nums">
                {fmt(Math.max(0, (timeSec || 0) - elapsedCapped))}
              </b>
              <span className="text-[12px] text-muted tracking-wide">до улики {pad(index + 1)}</span>
            </div>
          );
        })}
      </div>

      {archiveClues.length > 0 && (
        <>
          <div className="mt-10 text-[11px] tracking-[.2em] uppercase text-muted font-bold">
            Из прошлых глав
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 mt-3.5">
            {archiveClues.map(({ c, index }: any) => (
              <div
                key={index}
                className="rounded-lg p-5 text-[#2a1c14] flex flex-col min-h-[190px] opacity-80"
                style={{
                  background:
                    'repeating-linear-gradient(0deg, transparent 0 31px, rgba(80,50,30,.06) 31px 32px), radial-gradient(ellipse at 20% 0%, #fbf1dd, #f1e4cb 60%)',
                  boxShadow: '0 16px 40px -22px rgba(0,0,0,.6)'
                }}
              >
                <div className="flex items-center gap-3 mb-3">
                  <span className="w-8 h-8 rounded-lg bg-[#1d120c] text-[#efe3cc] grid place-items-center">
                    <i className={`fa-solid ${c.icon} text-[13px]`} />
                  </span>
                  <b className="text-[14.5px] text-[#1d120c] font-bold">{c.name}</b>
                  <ClueAudioButton url={c.audioUrl} />
                </div>
                <p className="m-0 flex-1 font-mono text-[13px] leading-relaxed text-[#3a281c]">{c.desc}</p>
                <small className="mt-3.5 pt-3 border-t border-dashed border-[rgba(42,28,20,.22)] text-[10px] tracking-[.16em] uppercase text-[#8a6a52] font-bold">
                  Глава {ROMAN[c.round - 1] || c.round}
                </small>
              </div>
            ))}
          </div>
        </>
      )}

    <div className="flex gap-3 mt-10 pt-6 border-t border-line flex-wrap">
      <button
        onClick={advance}
        disabled={busy}
        className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
      >
        {round >= 4 ? 'Финальная разгадка' : 'Голосование'} <i className="fa-solid fa-arrow-right" />
      </button>

      {onInjectClue && (
        <button
          onClick={onInjectClue}
          className="px-6 py-3.5 rounded-xl border border-accent text-accent font-bold text-[15px] inline-flex items-center gap-2.5 hover:bg-accent/10 transition"
        >
          <i className="fa-solid fa-bullhorn" />
          Вбросить улику
        </button>
      )}
    </div>


    </div>
  );
}

// ============================================================
// ELIMINATED CARD
// ============================================================

function EliminatedCard({ suspect }: { suspect: any }) {
  const [stamped, setStamped] = useState(false);
  const audio = useAudioButton(suspect.verdictAudioUrl);

  useEffect(() => {
    const t = setTimeout(() => {
      setStamped(true);
      try {
        const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
        if (!Ctx) return;
        const ctx = new Ctx();
        const now = ctx.currentTime;
        const buf = ctx.createBuffer(1, ctx.sampleRate * 0.15, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < data.length; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (ctx.sampleRate * 0.03));
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.35, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 800;
        src.connect(lp).connect(gain).connect(ctx.destination);
        src.start();
      } catch {}
    }, 500);
    return () => clearTimeout(t);
  }, [suspect.id]);

  return (
    <div className="relative bg-panel border border-line rounded-2xl p-8 md:p-12 mb-10 overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none rounded-2xl transition-opacity duration-300"
        style={{
          boxShadow: stamped ? '0 0 60px -10px rgba(242, 165, 65, 0.6) inset' : 'none',
          opacity: stamped ? 1 : 0
        }}
      />
      <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-accent mb-4">
        Вердикт следствия
      </div>

      <div className="flex items-start justify-between gap-5 flex-wrap mb-6 md:mb-8">
        <div className="flex items-center gap-5 flex-wrap">
          <span className="w-20 h-20 rounded-full grid place-items-center bg-panel2 border border-accent text-accent text-3xl">
            <i className={`fa-solid ${suspect.icon}`} />
          </span>
          <div>
            <div className="font-serif text-4xl md:text-5xl leading-tight text-text">{suspect.name}</div>
            <div className="text-[12px] tracking-wider uppercase text-muted mt-1">{suspect.role}</div>
          </div>
        </div>

        <div className="origin-center pointer-events-none -mt-6 md:-mt-10">
          <div
            style={{
              transform: `rotate(-8deg) scale(${stamped ? 1 : 2.2})`,
              opacity: stamped ? 0.9 : 0,
              transition: 'transform 0.35s cubic-bezier(.2,1.6,.4,1), opacity 0.2s ease-out',
              animation: stamped ? 'stampShake 0.4s ease-out' : 'none'
            }}
          >
            <div
              className="border-[6px] border-[#f2a541] px-8 py-3 rounded-md"
              style={{ boxShadow: '0 0 40px rgba(242, 165, 65, 0.4)', background: 'rgba(242, 165, 65, 0.05)' }}
            >
              <span
                className="font-serif font-bold tracking-[0.15em] text-[#f2a541] text-[clamp(28px,4vw,52px)] whitespace-nowrap"
                style={{ textShadow: '0 0 20px rgba(242, 165, 65, 0.5)' }}
              >
                НЕ УБИЙЦА
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="text-[15px] text-muted leading-relaxed m-0">
        {suspect.verdict ||
          'Большинство команд назвало этого подозреваемого — но это не убийца. Он выбывает из расследования.'}
      </p>

      {suspect.verdictAudioUrl && (
        <div className="mt-6 flex gap-3 flex-wrap">
          <button
            onClick={audio.toggle}
            className="px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm flex items-center gap-2"
          >
            <i className={`fa-solid ${audio.playing ? 'fa-pause' : 'fa-volume-high'}`} />
            {audio.playing ? 'Пауза' : 'Озвучить вердикт'}
          </button>
        </div>
      )}

      <style>{`
        @keyframes stampShake {
          0%   { transform: rotate(-8deg) scale(1); }
          20%  { transform: rotate(-10deg) scale(1); }
          40%  { transform: rotate(-6deg) scale(1); }
          60%  { transform: rotate(-9deg) scale(1); }
          100% { transform: rotate(-8deg) scale(1); }
        }
      `}</style>
    </div>
  );
}

// ============================================================
// FINAL VERDICT CARD
// ============================================================

function FinalVerdictCard({ suspect }: { suspect: any }) {
  const [stamped, setStamped] = useState(false);
  const audio = useAudioButton(suspect.verdictAudioUrl);

  useEffect(() => {
    const t = setTimeout(() => setStamped(true), 500);
    return () => clearTimeout(t);
  }, [suspect.id]);

  return (
    <div className="relative bg-panel border border-line rounded-2xl p-8 md:p-12 mb-10 overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none rounded-2xl transition-opacity duration-300"
        style={{
          boxShadow: stamped ? '0 0 60px -10px rgba(63, 179, 156, 0.6) inset' : 'none',
          opacity: stamped ? 1 : 0
        }}
      />
      <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-[#3fb39c] mb-4">
        Подозрения сняты
      </div>

      <div className="flex items-start justify-between gap-5 flex-wrap mb-6 md:mb-8">
        <div className="flex items-center gap-5 flex-wrap">
          <span className="w-20 h-20 rounded-full grid place-items-center bg-panel2 border border-[#3fb39c] text-[#3fb39c] text-3xl">
            <i className={`fa-solid ${suspect.icon}`} />
          </span>
          <div>
            <div className="font-serif text-4xl md:text-5xl leading-tight text-text">{suspect.name}</div>
            <div className="text-[12px] tracking-wider uppercase text-muted mt-1">{suspect.role}</div>
          </div>
        </div>

        <div className="origin-center pointer-events-none -mt-6 md:-mt-10">
          <div
            style={{
              transform: `rotate(8deg) scale(${stamped ? 1 : 2.2})`,
              opacity: stamped ? 0.9 : 0,
              transition: 'transform 0.35s cubic-bezier(.2,1.6,.4,1), opacity 0.2s ease-out',
              animation: stamped ? 'stampShakeGreen 0.4s ease-out' : 'none'
            }}
          >
            <div
              className="border-[6px] border-[#3fb39c] px-8 py-3 rounded-md"
              style={{ boxShadow: '0 0 40px rgba(63, 179, 156, 0.4)', background: 'rgba(63, 179, 156, 0.05)' }}
            >
              <span
                className="font-serif font-bold tracking-[0.15em] text-[#3fb39c] text-[clamp(28px,4vw,52px)] whitespace-nowrap"
                style={{ textShadow: '0 0 20px rgba(63, 179, 156, 0.5)' }}
              >
                ОПРАВДАН
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="text-[15px] text-muted leading-relaxed m-0">{suspect.verdict || ''}</p>

      {suspect.verdictAudioUrl && (
        <div className="mt-6 flex gap-3 flex-wrap">
          <button
            onClick={audio.toggle}
            className="px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm flex items-center gap-2"
          >
            <i className={`fa-solid ${audio.playing ? 'fa-pause' : 'fa-volume-high'}`} />
            {audio.playing ? 'Пауза' : 'Озвучить вердикт'}
          </button>
        </div>
      )}

      <style>{`
        @keyframes stampShakeGreen {
          0%   { transform: rotate(8deg) scale(1); }
          20%  { transform: rotate(6deg) scale(1); }
          40%  { transform: rotate(10deg) scale(1); }
          60%  { transform: rotate(7deg) scale(1); }
          100% { transform: rotate(8deg) scale(1); }
        }
      `}</style>
    </div>
  );
}

// ============================================================
// KILLER CARD
// ============================================================

function KillerCard({ suspect }: { suspect: any }) {
  const [stamped, setStamped] = useState(false);
  const audio = useAudioButton(suspect.verdictAudioUrl);

  useEffect(() => {
    const t = setTimeout(() => setStamped(true), 500);
    return () => clearTimeout(t);
  }, [suspect.id]);

  return (
    <div className="relative bg-panel border border-[#e0603a] rounded-2xl p-8 md:p-12 mb-10 overflow-hidden">
      <div
        className="absolute inset-0 pointer-events-none rounded-2xl transition-opacity duration-300"
        style={{
          boxShadow: stamped ? '0 0 80px -10px rgba(224, 96, 58, 0.8) inset' : 'none',
          opacity: stamped ? 1 : 0
        }}
      />
      <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-[#e0603a] mb-4">
        Убийца раскрыт
      </div>

      <div className="flex items-start justify-between gap-5 flex-wrap mb-6 md:mb-8">
        <div className="flex items-center gap-5 flex-wrap">
          <span className="w-20 h-20 rounded-full grid place-items-center bg-panel2 border border-[#e0603a] text-[#e0603a] text-3xl">
            <i className={`fa-solid ${suspect.icon}`} />
          </span>
          <div>
            <div className="font-serif text-4xl md:text-5xl leading-tight text-text">{suspect.name}</div>
            <div className="text-[12px] tracking-wider uppercase text-muted mt-1">{suspect.role}</div>
          </div>
        </div>

        <div className="origin-center pointer-events-none -mt-6 md:-mt-10">
          <div
            style={{
              transform: `rotate(-8deg) scale(${stamped ? 1 : 2.2})`,
              opacity: stamped ? 1 : 0,
              transition: 'transform 0.35s cubic-bezier(.2,1.6,.4,1), opacity 0.2s ease-out',
              animation: stamped ? 'stampShakeKiller 0.4s ease-out' : 'none'
            }}
          >
            <div
              className="border-[6px] border-[#e0603a] px-8 py-3 rounded-md"
              style={{ boxShadow: '0 0 50px rgba(224, 96, 58, 0.5)', background: 'rgba(224, 96, 58, 0.06)' }}
            >
              <span
                className="font-serif font-bold tracking-[0.15em] text-[#e0603a] text-[clamp(28px,4vw,52px)] whitespace-nowrap"
                style={{ textShadow: '0 0 24px rgba(224, 96, 58, 0.6)' }}
              >
                УБИЙЦА
              </span>
            </div>
          </div>
        </div>
      </div>

      <p className="text-[15px] text-muted leading-relaxed m-0">{suspect.description || ''}</p>

      {suspect.verdictAudioUrl && (
        <div className="mt-6 flex gap-3 flex-wrap">
          <button
            onClick={audio.toggle}
            className="px-4 py-2 rounded-lg border border-[#e0603a] text-[#e0603a] text-sm flex items-center gap-2"
          >
            <i className={`fa-solid ${audio.playing ? 'fa-pause' : 'fa-volume-high'}`} />
            {audio.playing ? 'Пауза' : 'Озвучить признание'}
          </button>
        </div>
      )}

      <style>{`
        @keyframes stampShakeKiller {
          0%   { transform: rotate(-8deg) scale(1); }
          20%  { transform: rotate(-11deg) scale(1); }
          40%  { transform: rotate(-5deg) scale(1); }
          60%  { transform: rotate(-9.5deg) scale(1); }
          100% { transform: rotate(-8deg) scale(1); }
        }
      `}</style>
    </div>
  );
}

// ============================================================
// RESULTS
// ============================================================

function Results({
  result,
  suspects,
  eliminated,
  eliminationOrder,
  killerId,
  advance,
  round,
  totalRounds,
  busy
}: any) {
  const elimId = result?.eliminatedId;
  const safeSuspects = suspects || [];
  const safeEliminated: string[] = eliminated || [];
  const elimSuspect = elimId ? safeSuspects.find((s: any) => s.id === elimId) : null;
  const isLast = round >= totalRounds;

  if (isLast) {
    const lastInOrder =
      Array.isArray(eliminationOrder) && eliminationOrder.length > 0
        ? eliminationOrder[eliminationOrder.length - 1]
        : null;

    const aliveNonKillers = safeSuspects.filter(
      (s: any) => s.id !== killerId && !safeEliminated.includes(s.id)
    );

    const anyNonKiller = [...safeSuspects].reverse().find((s: any) => s.id !== killerId);

    const lastId = lastInOrder || aliveNonKillers[0]?.id || anyNonKiller?.id;
    const lastSuspect =
      safeSuspects.find((s: any) => s.id === lastId) ||
      aliveNonKillers[0] ||
      anyNonKiller || {
        id: '-',
        name: '—',
        role: '',
        icon: 'fa-user',
        verdict: ''
      };

    return (
      <div>
        <h2 className="font-serif text-[clamp(36px,5vw,56px)] leading-none text-text font-semibold mb-8">
          Вердикт следствия
        </h2>
        <FinalVerdictCard suspect={lastSuspect} />
        <button
          onClick={advance}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
        >
          Финальная разгадка <i className="fa-solid fa-arrow-right" />
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="text-[11px] font-bold tracking-[0.2em] uppercase text-accent mb-3">
        Вердикт следствия
      </div>
      <h2 className="font-serif text-[clamp(44px,6vw,72px)] leading-none text-text font-semibold mb-10">
        Итоги раунда {round}
      </h2>
      {elimSuspect && <EliminatedCard suspect={elimSuspect} />}
      <button
        onClick={advance}
        disabled={busy}
        className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
      >
        Следующая глава <i className="fa-solid fa-arrow-right" />
      </button>
    </div>
  );
}

// ============================================================
// END
// ============================================================

function EndView({ state, onReset, onShowResults, code, sock, trace }: any) {
  const solutionAudio = useAudioButton(state.solutionAudioUrl);
  const killer = (state.fullSuspects || []).find((s: any) => s.isGuilty);

  return (
    <div>
      <h1 className="font-serif text-[clamp(44px,5.5vw,72px)] leading-none text-text font-semibold mb-6">
        Разгадка
      </h1>

      {killer && <KillerCard suspect={killer} />}

      <div className="bg-panel border-l-2 border-accent rounded-2xl p-6 mb-8 max-w-[820px] text-[17px] leading-relaxed text-text">
        {state.solution}
      </div>

      {state.solutionAudioUrl && (
        <div className="mb-6 flex gap-3 flex-wrap">
          <button
            onClick={solutionAudio.toggle}
            className="px-4 py-2 rounded-lg border border-line bg-panel hover:bg-panel2 text-sm flex items-center gap-2"
          >
            <i className={`fa-solid ${solutionAudio.playing ? 'fa-pause' : 'fa-volume-high'}`} />
            {solutionAudio.playing ? 'Пауза' : 'Озвучить разгадку'}
          </button>
        </div>
      )}

      <div className="flex gap-3 flex-wrap">
        <button
          onClick={() => {
            trace?.('show_results_click', {});
            if (onShowResults) onShowResults();
          }}
          className="px-6 py-3.5 rounded-xl border border-accent text-accent font-bold text-[15px] inline-flex items-center gap-2.5 hover:bg-accent/10 transition"
        >
          <i className="fa-solid fa-trophy" />
          Показать итоги расследования
        </button>
        <button
          onClick={onReset}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90"
        >
          Сыграть это дело снова
        </button>
        <button
          onClick={() => {
            trace?.('host_close_click', {});
            sock.current.emit('host:close', { code });
            window.location.href = '/host';
          }}
          className="px-6 py-3.5 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-[15px] inline-flex items-center"
        >
          Новое дело
        </button>
      </div>
    </div>
  );
}

// ============================================================
// ACCUSE MODAL
// ============================================================

function AccuseModal({
  suspects,
  onClose,
  onConfirm
}: {
  suspects: any[];
  onClose: () => void;
  onConfirm: () => void;
}) {
  const [pick, setPick] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-30 bg-[rgba(8,4,3,.85)] grid place-items-center p-5 overflow-y-auto"
      onClick={e => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="relative max-w-[760px] w-full bg-[#1a110d] border border-line rounded-[22px] p-8 md:p-9 my-8">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 w-9 h-9 rounded-full border border-line bg-white/[.04] grid place-items-center text-text hover:bg-white/10"
        >
          <i className="fa-solid fa-xmark text-sm" />
        </button>
        <div className="text-[11px] font-bold tracking-[.2em] uppercase text-accent mb-2">
          Обвинение только одно
        </div>
        <h2 className="font-serif text-4xl text-text font-semibold mb-3 m-0">Кто убийца?</h2>
        <p className="text-[14px] text-[#b9a898] m-0 mb-6">
          {pick
            ? `Вы обвиняете: ${suspects.find(s => s.id === pick)?.name}. Уверены?`
            : 'Выберите подозреваемого, которого обвиняете. Второго шанса не будет.'}
        </p>
        <div className="grid md:grid-cols-2 gap-3 mb-6">
          {suspects.map((s: any) => (
            <button
              key={s.id}
              onClick={() => setPick(s.id)}
              className={
                'text-left w-full p-4 rounded-2xl border bg-panel flex gap-3.5 transition ' +
                (pick === s.id ? 'border-accent bg-panel2' : 'border-line hover:border-accent/60')
              }
            >
              <span className="flex-none w-11 h-11 rounded-full grid place-items-center font-serif text-lg font-bold text-[#1a0f0a] bg-gradient-to-br from-accent to-[#f3e6cf]">
                {initials(s.name)}
              </span>
              <div>
                <div className="text-[15px] text-text font-bold m-0">{s.name}</div>
                <div className="text-[12.5px] text-accent font-semibold mb-2">{s.role}</div>
                <div className="text-[12.5px] text-[#c3b2a2] leading-snug">
                  <div>
                    <b className="text-[#e6d6c0]">Мотив:</b> {s.motive}
                  </div>
                  <div>
                    <b className="text-[#e6d6c0]">Алиби:</b> {s.alibi}
                  </div>
                </div>
              </div>
            </button>
          ))}
        </div>
        <div className="flex gap-3 flex-wrap">
          <button
            onClick={onConfirm}
            disabled={!pick}
            className="px-6 py-3.5 rounded-xl bg-red-500 text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:bg-red-400 disabled:opacity-40 transition"
          >
            <i className="fa-solid fa-gavel" />
            Обвинить
          </button>
          <button
            onClick={onClose}
            className="px-6 py-3.5 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-[15px]"
          >
            Отмена
          </button>
        </div>
      </div>
    </div>
  );
}

function VotingCountdown({
  votingStartedAt,
  duration = 60
}: {
  votingStartedAt?: number | null;
  duration?: number;
}) {
  const [left, setLeft] = useState(() => {
    if (!votingStartedAt) return duration;
    return Math.max(0, duration - Math.floor((Date.now() - votingStartedAt) / 1000));
  });
  useEffect(() => {
    if (!votingStartedAt) {
      setLeft(duration);
      return;
    }
    const tick = () => {
      setLeft(Math.max(0, duration - Math.floor((Date.now() - votingStartedAt) / 1000)));
    };
    tick();
    const t = setInterval(tick, 1000);
    return () => clearInterval(t);
  }, [votingStartedAt, duration]);
  return <span>0:{String(left).padStart(2, '0')}</span>;
}

// ============================================================
// RESULTS FINAL
// ============================================================

function ResultsFinal({ teams, onReset, code, sock, trace, totalRounds }: any) {
  const sorted = [...(teams || [])].sort((a: any, b: any) => b.score - a.score);
  const fmtScore = (n: number) => (n > 0 ? `+${n}` : `${n}`);
  // Сколько раундов реально играли
  const rounds = Math.max(
    totalRounds || 0,
    ...((teams || []) as any[]).map((t: any) => (t.roundScores || []).length),
    1
  );

  return (
    <div>
      <h1 className="font-serif text-[clamp(44px,5.5vw,72px)] leading-none text-text font-semibold mb-3">
        Итоги расследования
      </h1>
      <div className="text-[15px] text-[#b3a698] leading-relaxed max-w-[720px] mb-8">
        <p className="m-0 mb-2">
          Спасибо за игру! До встречи в новых расследованиях — каждое дело хранит свою тайну.
        </p>
        <p className="m-0">Соберите друзей за столом и попробуйте раскрыть следующее преступление.</p>
      </div>
      <div className="bg-panel border border-line rounded-2xl overflow-x-auto mb-10">
        <table className="w-full text-sm min-w-[560px]">
          <thead>
            <tr>
              <th className="text-left text-[10.5px] tracking-wider uppercase text-muted font-bold p-4 border-b border-line">Место</th>
              <th className="text-left text-[10.5px] tracking-wider uppercase text-muted font-bold p-4 border-b border-line">Команда</th>
              {Array.from({ length: rounds }, (_, i) => (
                <th
                  key={i}
                  className="text-right text-[10.5px] tracking-wider uppercase text-muted font-bold p-4 border-b border-line"
                >
                  Р{i + 1}
                </th>
              ))}
              <th className="text-right text-[10.5px] tracking-wider uppercase text-muted font-bold p-4 border-b border-line">Итого</th>
            </tr>
          </thead>
          <tbody>
            {sorted.map((t: any, i: number) => {
              const rs = t.roundScores || [];
              return (
                <tr key={t.id} className="border-b border-line last:border-0">
                  <td className="p-4">
                    {i === 0 ? (
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-accent text-white">
                        <i className="fa-solid fa-crown text-[12px]" />
                      </span>
                    ) : (
                      <span className="inline-flex items-center justify-center w-8 h-8 rounded-full bg-panel2 text-muted font-semibold text-[13px]">
                        {i + 1}
                      </span>
                    )}
                  </td>
                  <td className="p-4 text-text">{t.name}</td>
                  {Array.from({ length: rounds }, (_, ri) => (
                    <td
                      key={ri}
                      className={
                        'p-4 text-right tabular-nums ' +
                        ((rs[ri] ?? 0) < 0
                          ? 'text-accent'
                          : (rs[ri] ?? 0) > 0
                          ? 'text-green-400'
                          : 'text-muted')
                      }
                    >
                      {(rs[ri] ?? 0) === 0 ? '—' : fmtScore(rs[ri])}
                    </td>
                  ))}
                  <td className="p-4 text-right font-serif text-2xl font-bold text-text tabular-nums">
                    {t.score}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex gap-3 flex-wrap">
        <button
          onClick={onReset}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90"
        >
          Сыграть это дело снова
        </button>
        <button
          onClick={() => {
            trace?.('host_close_click', {});
            sock.current.emit('host:close', { code });
            window.location.href = '/host';
          }}
          className="px-6 py-3.5 rounded-xl border border-line bg-panel text-muted hover:bg-panel2 text-[15px] inline-flex items-center"
        >
          Новое дело
        </button>
      </div>
    </div>
  );
}

// ============================================================
// DEMO STORY / DEMO INTRO
// ============================================================

function DemoStory({ chapter, advance, busy }: any) {
  return (
    <div className="max-w-[780px] mt-6">
      <div className="text-[11px] font-bold tracking-[0.22em] uppercase text-accent mb-3">
        Глава 1
      </div>
      <h1 className="font-serif text-[clamp(44px,6vw,72px)] leading-none text-text font-semibold mb-4">
        {chapter?.title || 'Преступление'}
      </h1>
      {chapter?.atmosphere && (
        <div className="flex items-center gap-2.5 font-mono text-[12.5px] text-muted mb-8">
          <i className="fa-solid fa-feather-pointed text-accent text-[13px]" />
          <span>{chapter.atmosphere}</span>
        </div>
      )}
      <p className="my-8 pl-7 border-l-2 border-accent text-[18px] leading-[1.75] text-text max-w-[680px]">
        {chapter?.text || ''}
      </p>
      <button
        onClick={advance}
        disabled={busy}
        className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
      >
        К голосованию <i className="fa-solid fa-gavel" />
      </button>
    </div>
  );
}

function DemoIntro({ scenario, advance, busy }: any) {
  return (
    <div className="grid md:grid-cols-2 gap-10 lg:gap-16 items-start">
      <div>
        <div className="text-[11px] font-bold tracking-[.2em] uppercase text-accent mb-3">
          Демо · Правила игры
        </div>
        <h1 className="font-serif text-[clamp(44px,5.5vw,72px)] leading-none text-text font-semibold mb-4">
          {scenario.title}
        </h1>
        <p className="text-[16px] text-[#cdbca8] leading-relaxed mb-8">{scenario.description}</p>

        <dl className="space-y-5 m-0">
          <div>
            <dt className="text-[10.5px] tracking-[.2em] uppercase text-accent font-bold mb-1.5">Преступление</dt>
            <dd className="m-0 text-[15px] text-text">{scenario.crime}</dd>
          </div>
          <div>
            <dt className="text-[10.5px] tracking-[.2em] uppercase text-accent font-bold mb-1.5">Жертва</dt>
            <dd className="m-0 text-[15px] text-text">{scenario.victim}</dd>
          </div>
          <div>
            <dt className="text-[10.5px] tracking-[.2em] uppercase text-accent font-bold mb-1.5">Место</dt>
            <dd className="m-0 text-[15px] text-text">{scenario.location}</dd>
          </div>
        </dl>

        <div className="flex gap-3 mt-10 flex-wrap">
          <button
            onClick={advance}
            disabled={busy}
            className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
          >
            Начать главу <i className="fa-solid fa-arrow-right" />
          </button>
        </div>
      </div>

      <div>
        <h3 className="font-serif text-[26px] text-text flex items-center gap-3 m-0 mb-4">
          <i className="fa-solid fa-scroll text-accent text-base" />
          Правила игры
        </h3>
        <ol className="list-none p-0 m-0 space-y-2.5">
          {GAME_RULES.map((r: any) => (
            <li key={r.n} className="flex gap-4 p-4 rounded-xl bg-panel border border-line">
              <span className="flex-none w-8 h-8 rounded-full border border-accent text-accent grid place-items-center text-[11px] font-bold">
                {r.n}
              </span>
              <div>
                <h4 className="text-[14.5px] text-text font-bold m-0 mb-1">{r.title}</h4>
                <p className="text-[13px] text-[#b9a898] leading-snug m-0 whitespace-pre-line">{r.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}