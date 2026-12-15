import { useEffect, useState } from 'react';

export type CustomSetup = {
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

export default function CustomBuilderScreen({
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
