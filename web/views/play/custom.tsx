import { useEffect, useRef, useState } from 'react';
import { fmt } from '../../utils';

const CARD_POOLS = {
  role: [
    'Владелец ресторана', 'Главный шеф-повар', 'Су-шеф', 'Официант', 'Бармен',
    'Сомелье', 'Ресторанный критик', 'Инспектор санэпидемстанции', 'VIP-гость',
    'Уборщик', 'Гардеробщик', 'Менеджер зала', 'Курьер доставки', 'Бывший партнёр',
    'Повар-кондитер', 'Постоянный клиент', 'Уволенный сотрудник', 'Фуд-блогер',
    'Швейцар', 'Поставщик мяса', 'Судья кулинарного шоу', 'Спонсор ресторана',
    'Журналист-расследователь', 'Начальник охраны', 'Пианист (играл всю ночь)'
  ],
  hook: [
    'Новичок (работает всего неделю)', 'Старый друг жертвы (знал его 10 лет)',
    'Тайно влюблённый в жертву', 'Тот, кого вчера уволили',
    'Тот, кому обещали повышение и кинули', 'Должник жертвы (должен миллион)',
    'Тот, кто шантажировал жертву', 'Бывший муж/жена жертвы',
    'Тот, кто нашёл труп первым', 'Человек с уголовным прошлым',
    'Тот, кого жертва публично опозорила', 'Скрывает роман с женой шефа',
    'Страдает амнезией (не помнит вечер)', 'Тайно записывает всё на диктофон',
    'Уволен, но притворяется сотрудником', 'Сегодня день рождения (и никто не поздравил)',
    'Тайно продаёт рецепты конкурентам', 'Пишет книгу о тайнах ресторана',
    'Пытается подставить другого игрока', 'Находится здесь под чужим именем'
  ],
  motive: [
    'Карьера: жертва снова отдала проект другому', 'Месть: жертва уволила брата без выходного пособия',
    'Страх: в тот вечер узнал об увольнении', 'Деньги: долю выкупили за бесценок перед взлётом',
    'Долг в 100 000 рублей', 'Измена с чужой женой', 'Кража из кассы (200 000 руб.)',
    'Шантаж (были фото компромата)', 'Ревность (жертва флиртовала с моим партнёром)',
    'Потеря наследства (жертва изменила завещание)', 'Скрытая любовь к жертве (отказ)',
    'Подменил элитный виски дешёвым', 'Шантажирует директора',
    'Тайно сливает отзывы конкурентам', 'Огромный долг в микрофинансовой',
    'Скрывает, что он банкрот', 'Жертва узнала о моих поддельных документах'
  ],
  alibi: [
    'Работал в зале, гости подтверждают — выходил дважды', 'Был в погребе, журнал заполнен до 22:40',
    'Курил на служебном крыльце, есть окурки', 'Утверждает, что не заходил внутрь — камера не работала',
    'Был на кухне, готовил', 'Был в баре, смешивал коктейль',
    'Был в кабинете, считал выручку', 'Был на парковке, грел машину',
    'Был в раздевалке, переодевался', 'Был у чёрного хода, выносил мусор',
    'В холодильной камере (перебирал мясо)', 'На чердаке (искал старые коробки)',
    'В комнате охраны (смотрел камеры)', 'В соседнем баре (отлучался на 10 минут)',
    'На крыше (любовался огнями)', 'В бухгалтерии (считал выручку)'
  ]
};

function pickChips(key: keyof typeof CARD_POOLS, offset: number, count = 4): string[] {
  const pool = CARD_POOLS[key];
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    out.push(pool[(offset + i * 7) % pool.length]);
  }
  return [...new Set(out)];
}

// ============================================================
// RAIN CANVAS (как было)
// ============================================================

export function RainCanvas({ opacity = 0.5, lightning = false }: { opacity?: number; lightning?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const x = c.getContext('2d');
    if (!x) return;
    const cv = c;
    const cx = x;
    const root = document.documentElement;

    let w = 0, h = 0;
    type Drop = { x: number; y: number; l: number; s: number; a: number };
    let drops: Drop[] = [];
    type Bolt = { x1: number; y1: number; x2: number; y2: number };
    let boltPoints: Bolt[] = [];
    let boltOpacity = 0;
    let flash = 0;
    let nextStrike = 2.5;
    let secondAt = 0;
    let elapsed = 0;

    function resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = window.innerWidth;
      h = window.innerHeight;
      cv.width = w * dpr;
      cv.height = h * dpr;
      cx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drops = Array.from({ length: Math.floor((w * h) / 9000) }, mk);
    }
    function mk(): Drop {
      const z = Math.random();
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        l: 8 + z * 16,
        s: 4 + z * 6,
        a: 0.05 + Math.random() * 0.15
      };
    }

    function makeBolt() {
      boltPoints = [];
      function branch(sx: number, sy: number, length: number, dir: number, depth: number) {
        const steps = 14 - depth * 4;
        const seg = length / steps;
        let px = sx;
        let py = sy;
        for (let i = 0; i < steps; i++) {
          const nx = px + (Math.random() - 0.5) * seg * 1.6 + dir * seg * 0.35;
          const ny = py - seg * (0.7 + Math.random() * 0.5);
          boltPoints.push({ x1: px, y1: py, x2: nx, y2: ny });
          if (depth < 2 && Math.random() < 0.2) {
            branch(nx, ny, length * 0.45, Math.random() < 0.5 ? -1 : 1, depth + 1);
          }
          px = nx;
          py = ny;
        }
      }
      const startX = w * (0.25 + Math.random() * 0.5);
      branch(startX, h * 0.05, h * 0.7, (Math.random() - 0.5) * 0.5, 0);
    }

    let lastT = performance.now();
    let raf = 0;

    function loop(now: number) {
      raf = requestAnimationFrame(loop);
      const dt = Math.min((now - lastT) / 1000, 0.05);
      lastT = now;
      elapsed += dt;

      if (lightning) {
        if (elapsed > nextStrike) {
          const power = 0.6 + Math.random() * 0.4;
          makeBolt();
          boltOpacity = power;
          flash = power;
          secondAt = Math.random() < 0.65 ? elapsed + 0.12 + Math.random() * 0.18 : 0;
          nextStrike = elapsed + 7 + Math.random() * 11;
        }
        if (secondAt && elapsed > secondAt) {
          flash = Math.max(flash, 0.75);
          boltOpacity = 0.85;
          secondAt = 0;
        }
        flash = Math.max(0, flash - dt * 2.4);
        boltOpacity = Math.max(0, boltOpacity - dt * 3.5);
        root.style.setProperty('--flash', flash.toFixed(3));
      }

      cx.clearRect(0, 0, w, h);
      cx.lineWidth = 1;

      cx.strokeStyle = `rgba(190, 200, 215, ${0.18 + flash * 0.4})`;
      for (const d of drops) {
        cx.beginPath();
        cx.moveTo(d.x, d.y);
        cx.lineTo(d.x - 1, d.y + d.l);
        cx.stroke();
        d.y += d.s * dt * 60;
        if (d.y > h) {
          d.y = -d.l;
          d.x = Math.random() * w;
        }
      }

      if (lightning && boltOpacity > 0.01 && boltPoints.length > 0) {
        const offsets = [0, 0.8, -0.8];
        cx.lineCap = 'round';
        cx.lineJoin = 'round';
        for (const offset of offsets) {
          cx.strokeStyle = `rgba(220, 235, 255, ${boltOpacity * (offset === 0 ? 1 : 0.45)})`;
          cx.lineWidth = offset === 0 ? 1.6 : 1;
          cx.beginPath();
          cx.moveTo(boltPoints[0].x1 + offset, boltPoints[0].y1);
          for (const p of boltPoints) cx.lineTo(p.x2 + offset, p.y2);
          cx.stroke();
        }
      }
    }

    resize();
    window.addEventListener('resize', resize);
    raf = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      root.style.removeProperty('--flash');
    };
  }, [lightning]);

  return (
    <canvas
      ref={ref}
      className="fixed inset-0 w-full h-full pointer-events-none"
      style={{ zIndex: 0, opacity }}
      aria-hidden="true"
    />
  );
}

// ============================================================
// CUSTOM: карточка игрока
// ============================================================

type CustomCard = {
  role: string;
  hook: string;
  motive: string;
  alibi: string;
  location: string;
  partner: string;
};

const LOCATIONS = ['Кухня', 'Бар', 'Зал', 'Улица', 'Туалет', 'Подсобка', 'VIP-зона'];

export function CustomBuildScreen({
  state,
  code,
  sock,
  myTeam,
  nickname
}: {
  state: any;
  code: string;
  sock: any;
  myTeam: any;
  nickname: string;
}) {
  const [card, setCard] = useState<CustomCard>({
    role: '',
    hook: '',
    motive: '',
    alibi: '',
    location: '',
    partner: 'Один'
  });
  const [sent, setSent] = useState(false);
  const [err, setErr] = useState('');
  const [shuffleTick, setShuffleTick] = useState(0);

  const chipSets = {
    role: pickChips('role', shuffleTick * 3),
    hook: pickChips('hook', shuffleTick * 3 + 1),
    motive: pickChips('motive', shuffleTick * 3 + 1),
    alibi: pickChips('alibi', shuffleTick * 3 + 2)
  };

  const isValid =
    card.role.trim().length > 0 &&
    card.hook.trim().length > 0 &&
    card.motive.trim().length > 0 &&
    card.alibi.trim().length > 0 &&
    card.location.length > 0;

  function submit() {
    if (!isValid) {
      setErr('Заполните все поля');
      return;
    }
    setErr('');
    sock.emit('custom:submit-card', { code, card }, (res: any) => {
      if (res?.error) {
        setErr(res.error);
        return;
      }
      setSent(true);
    });
  }

  const field = (
    label: string,
    key: 'role' | 'hook' | 'motive' | 'alibi',
    placeholder: string,
    max: number,
    area: boolean
  ) => (
    <div>
      <label className="block text-[11px] uppercase tracking-wider text-[#8d837b] mb-1.5">
        {label}
      </label>
      <div className="flex gap-2">
        {area ? (
          <textarea
            value={card[key]}
            onChange={e => setCard({ ...card, [key]: e.target.value.slice(0, max) })}
            placeholder={placeholder}
            maxLength={max}
            rows={2}
            className="flex-1 bg-black/30 border border-[#2a2421] rounded-[10px] px-4 py-3 text-[#e9e2da] text-[15px] outline-none focus:border-[#5a3a30] resize-none"
          />
        ) : (
          <input
            value={card[key]}
            onChange={e => setCard({ ...card, [key]: e.target.value.slice(0, max) })}
            placeholder={placeholder}
            maxLength={max}
            className="flex-1 h-[52px] bg-black/30 border border-[#2a2421] rounded-[10px] px-4 text-[#e9e2da] text-[15px] outline-none focus:border-[#5a3a30]"
          />
        )}
        <button
          type="button"
          onClick={() => {
            const pool = CARD_POOLS[key];
            const fresh = pool[(shuffleTick * 5 + Math.floor(Math.random() * pool.length)) % pool.length];
            setCard({ ...card, [key]: fresh });
            setShuffleTick(t => t + 1);
          }}
          className="flex-none w-[52px] rounded-[10px] border border-[#2a2421] text-[#a79f93] hover:text-[#e9e2da] hover:border-[#4a3e38] transition"
          title="Другие карты"
        >
          <i className="fa-solid fa-shuffle" />
        </button>
      </div>
      <div className="flex flex-wrap gap-2 mt-2">
        {chipSets[key].map(v => (
          <button
            key={v}
            type="button"
            onClick={() => setCard({ ...card, [key]: v.slice(0, max) })}
            className={
              'px-3 py-1.5 rounded-lg border text-[12.5px] text-left max-w-full transition ' +
              (card[key] === v.slice(0, max)
                ? 'border-[#9b3f2c] bg-[#9b3f2c14] text-[#f1e9df]'
                : 'border-[#2a2421] text-[#a79f93] hover:border-[#4a3e38]')
            }
          >
            {v.length > max ? v.slice(0, max) : v}
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="relative min-h-screen flex justify-center bg-[#100e0c] text-[#d8d2c8] overflow-hidden">
      <RainCanvas opacity={0.35} lightning />
      <main className="relative z-[2] w-full max-w-[480px] px-5 py-6">
        <div className="flex justify-between items-center mb-6 text-[12px] text-[#8c7f74]">
          <span>Ваша карточка</span>
          <span>{myTeam?.name || ''}</span>
        </div>

        <h2 className="font-['Cormorant_Garamond'] text-[32px] font-semibold text-[#f1e9df] mb-2">
          Кто вы в этом деле?
        </h2>
        <p className="text-[13.5px] text-[#a79f93] mb-6">
          Ведущий уже задал обстоятельства. Теперь расскажите о себе — эти данные увидят все.
        </p>

        {sent ? (
          <div className="text-center py-12">
            <i className="fa-solid fa-circle-check text-[48px] text-[#3fb39c] mb-4" />
            <div className="font-['Cormorant_Garamond'] text-[26px] text-[#f1e9df] mb-2">
              Карточка отправлена
            </div>
            <p className="text-[14px] text-[#a79f93]">Ждём остальных игроков…</p>
          </div>
        ) : (
          <>
            <div className="space-y-4">
              {field('Роль', 'role', 'Су-шеф', 40, false)}
              {field('Характеристика', 'hook', 'Ждала место шефа три года', 90, false)}
              {field('Мотив', 'motive', 'Карьера: Антон отдал её проект другому', 140, true)}
              {field('Алиби', 'alibi', 'Работала в зале, гости подтверждают', 140, true)}

              <div>
                <label className="block text-[11px] uppercase tracking-wider text-[#8d837b] mb-1.5">
                  Где вы были в {state.customSetup?.time || '23:00'}?
                </label>
                <div className="flex flex-wrap gap-2">
                  {LOCATIONS.map(l => (
                    <button
                      key={l}
                      onClick={() => setCard({ ...card, location: l })}
                      className={
                        'px-3 py-2 rounded-lg border text-[13px] transition ' +
                        (card.location === l
                          ? 'border-[#9b3f2c] bg-[#9b3f2c14] text-[#f1e9df]'
                          : 'border-[#2a2421] text-[#a79f93] hover:border-[#4a3e38]')
                      }
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {err && <div className="text-[12px] text-[#c96a52] mt-3">{err}</div>}

            <button
              onClick={submit}
              disabled={!isValid}
              className="w-full mt-6 h-[54px] rounded-[10px] bg-[#9b3f2c] text-[#f6ece4] text-[15px] font-semibold disabled:bg-[#3a2621] disabled:text-[#7d6760] disabled:cursor-not-allowed transition"
            >
              Отправить карточку
              <i className="fa-solid fa-paper-plane ml-2" />
            </button>
          </>
        )}
      </main>
    </div>
  );
}

export function CustomTabsScreen({
  state,
  myTeam,
  nickname,
  round,
  roundStartedAt,
  roundDurationSec,
  isKiller
}: {
  state: any;
  myTeam: any;
  nickname: string;
  round: number;
  roundStartedAt?: number | null;
  roundDurationSec?: number;
  isKiller: boolean;
}) {
  const clues: any[] = state.clues || [];
  const [tab, setTab] = useState<'clues' | 'story'>('clues');
  const [seenCount, setSeenCount] = useState(0);
  const [now, setNow] = useState(Date.now());
  const eliminatedIds: string[] = state.eliminatedTeamIds || [];
  const iAmOut = !!myTeam && eliminatedIds.includes(myTeam.id);
  const iAmKiller = !!isKiller;

  useEffect(() => {
    setSeenCount(clues.length);
  }, []);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const fresh = clues.length - seenCount;
  const setup = state.customSetup;
  const elapsed = roundStartedAt
    ? Math.max(0, Math.floor(((roundDurationSec || 600) * 1000 - (now - roundStartedAt)) / 1000))
    : null;

  const switchTab = (t: 'clues' | 'story') => {
    setTab(t);
    if (t === 'clues') setSeenCount(clues.length);
  };

  return (
    <div className="relative min-h-screen flex justify-center bg-[#0d0c0b] text-[#e8e2d6] overflow-hidden">
      <RainCanvas opacity={0.35} lightning />
      <main className="relative z-[2] w-full max-w-[480px] px-5 py-6">
        <div className="flex items-center justify-between gap-3 mb-5">
          <div className="flex gap-2">
            <button
              onClick={() => switchTab('clues')}
              className={
                'relative px-4 py-2 rounded-[10px] border text-[13px] font-semibold transition ' +
                (tab === 'clues'
                  ? 'border-[#9b3f2c] bg-[#9b3f2c14] text-[#f1e9df]'
                  : 'border-[#2a2421] text-[#a79f93] hover:border-[#4a3e38]')
              }
            >
              <i className="fa-solid fa-fingerprint mr-1.5" />
              Улики
              {fresh > 0 && tab !== 'clues' && (
                <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#9b3f2c] text-white text-[10px] font-bold grid place-items-center">
                  {fresh}
                </span>
              )}
            </button>
            <button
              onClick={() => switchTab('story')}
              className={
                'px-4 py-2 rounded-[10px] border text-[13px] font-semibold transition ' +
                (tab === 'story'
                  ? 'border-[#9b3f2c] bg-[#9b3f2c14] text-[#f1e9df]'
                  : 'border-[#2a2421] text-[#a79f93] hover:border-[#4a3e38]')
              }
            >
              <i className="fa-solid fa-scroll mr-1.5" />
              Сюжет
            </button>
          </div>
          {elapsed !== null && (
            <div className="font-['JetBrains_Mono'] text-[15px] text-[#d0664d] tabular-nums">
              {fmt(elapsed)}
            </div>
          )}
        </div>

        {iAmKiller && (
          <div className="mb-5 px-4 py-3 rounded-[10px] border border-[#b3261e66] bg-[#b3261e14] text-[12.5px] text-[#ff8a80] flex items-center gap-2.5">
            <i className="fa-solid fa-skull" />
            Вы — убийца. Отведите подозрения.
          </div>
        )}
        {iAmOut && (
          <div className="mb-5 px-4 py-3 rounded-[10px] border border-[#3a342a] bg-black/25 text-[12.5px] text-[#a79f93] flex items-center gap-2.5">
            <i className="fa-solid fa-eye-slash" />
            Вы выбыли — смотрите, что происходит, но голосовать больше нельзя.
          </div>
        )}

        {tab === 'clues' ? (
          clues.length === 0 ? (
            <div className="text-center py-16 border border-dashed border-[#3a342a] rounded-2xl">
              <i className="fa-solid fa-fingerprint text-[26px] text-[#6f675a] mb-3 block" />
              <div className="text-[14px] text-[#8d837b]">Улик пока нет</div>
              <div className="text-[12px] text-[#6f675a] mt-1">Ведущий вбросит их в ходе игры</div>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {[...clues].reverse().map((c, i) => (
                <div
                  key={`${c.name}-${i}`}
                  className="rounded-lg p-4 text-[#2a1c14] flex flex-col"
                  style={{
                    background:
                      'repeating-linear-gradient(0deg, transparent 0 31px, rgba(80,50,30,.06) 31px 32px), radial-gradient(ellipse at 20% 0%, #fbf1dd, #f1e4cb 60%)',
                    boxShadow: '0 12px 30px -18px rgba(0,0,0,.8)'
                  }}
                >
                  <div className="flex items-center gap-3 mb-2">
                    <span className="w-8 h-8 rounded-lg bg-[#1d120c] text-[#efe3cc] grid place-items-center flex-none">
                      <i className={`fa-solid ${c.icon || 'fa-bullhorn'} text-[13px]`} />
                    </span>
                    <b className="text-[14px] text-[#1d120c]">{c.name}</b>
                    {i < fresh && (
                      <span className="ml-auto text-[9px] tracking-[.14em] uppercase font-bold text-[#9b3f2c] border border-[#9b3f2c55] rounded px-1.5 py-0.5">
                        новое
                      </span>
                    )}
                  </div>
                  <p className="m-0 font-mono text-[12.5px] leading-relaxed text-[#3a281c]">{c.desc}</p>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="rounded-2xl border border-[#2c2821] bg-[#16140f] p-5">
            <div className="text-[11px] tracking-[.2em] uppercase text-[#c8964a] mb-3">
              Обстоятельства дела
            </div>
            <p className="m-0 font-['Cormorant_Garamond'] text-[20px] leading-snug text-[#f1e9df] mb-4">
              {setup?.type}. Жертва — {setup?.victim}. Место — {setup?.place}. Время — {setup?.time}. Орудие — {setup?.weapon}.
            </p>
            {setup?.details && (
              <p className="m-0 text-[14px] text-[#a79f93] leading-relaxed">{setup.details}</p>
            )}
            <div className="mt-5 pt-4 border-t border-dashed border-[#3a342a] text-[13px] text-[#a79f93]">
              <b className="text-[#e8e2d6] font-semibold">Раунд {round}</b> из {state.totalRounds}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export function CustomVotingScreen({
  state,
  myTeam,
  nickname,
  onVote,
  votingStartedAt,
  votingDurationSec
}: {
  state: any;
  myTeam: any;
  nickname: string;
  onVote: (id: string) => void;
  votingStartedAt?: number | null;
  votingDurationSec?: number;
}) {
  const [pending, setPending] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());
  const eliminatedIds: string[] = state.eliminatedTeamIds || [];
  const iAmOut = !!myTeam && eliminatedIds.includes(myTeam.id);
  const voted = !!myTeam?.vote;
  const suspects: any[] = (state.scenario?.suspects || []).filter(
    (s: any) => !eliminatedIds.includes(s.id)
  );
  const votersTotal = (state.teams || []).filter((t: any) => !eliminatedIds.includes(t.id)).length;
  const votersDone = (state.teams || []).filter(
    (t: any) => !eliminatedIds.includes(t.id) && t.vote
  ).length;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  const left = votingStartedAt
    ? Math.max(0, (votingDurationSec || 60) - Math.floor((now - votingStartedAt) / 1000))
    : null;

  const nameOf = (id: string) =>
    (state.teams || []).find((t: any) => t.id === id)?.name || '—';

  return (
    <div className="relative min-h-screen bg-[#0d0c0b] text-[#ece4d4] overflow-hidden">
      <RainCanvas opacity={0.3} />
      <main className="relative z-[2] max-w-[480px] mx-auto px-5 pb-10">
        <header className="flex justify-between items-center py-5">
          <div>
            <div className="font-['IBM_Plex_Mono'] text-[11px] tracking-[.18em] uppercase text-[#b3261e] mb-1">
              Раунд {state.round} · {votersDone}/{votersTotal} проголосовали
            </div>
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[32px] leading-tight">
              Кто убийца?
            </h1>
          </div>
          {left !== null && (
            <div className="font-['JetBrains_Mono'] text-[18px] text-[#d0664d] tabular-nums">
              {fmt(left)}
            </div>
          )}
        </header>

        {iAmOut ? (
          <div className="text-center py-14 border border-dashed border-[#3a342a] rounded-2xl">
            <i className="fa-solid fa-eye-slash text-[26px] text-[#6f675a] mb-3 block" />
            <div className="text-[15px] text-[#a79f93]">Вы выбыли и не можете голосовать</div>
            <div className="text-[12.5px] text-[#6f675a] mt-1">Наблюдайте за голосованием на экране</div>
          </div>
        ) : voted ? (
          <div className="text-center py-14">
            <i className="fa-solid fa-circle-check text-[40px] text-[#3fb39c] mb-4" />
            <div className="font-['Cormorant_Garamond'] text-[24px] text-[#f1e9df] mb-2">
              Голос принят
            </div>
            <p className="text-[14px] text-[#a79f93] m-0">
              Вы обвинили: <b className="text-[#d0664d]">{nameOf(myTeam.vote)}</b>
            </p>
          </div>
        ) : pending ? (
          <div className="rounded-2xl border border-[#2c2821] bg-[#16140f] p-6 text-center">
            <div className="text-[11px] tracking-[.2em] uppercase text-[#b3261e] mb-3">
              Подтверждение
            </div>
            <h2 className="font-['Cormorant_Garamond'] text-[28px] text-[#f1e9df] mb-2">
              Обвинить {nameOf(pending)}?
            </h2>
            <p className="text-[13px] text-[#a79f93] mb-6">Изменить голос будет нельзя.</p>
            <div className="flex gap-2.5 justify-center">
              <button
                onClick={() => setPending(null)}
                className="px-5 py-3 rounded-[10px] border border-[#3a342a] text-[#a79f93] text-[14px]"
              >
                Отмена
              </button>
              <button
                onClick={() => onVote(pending)}
                className="px-5 py-3 rounded-[10px] bg-[#9b3f2c] text-white text-[14px] font-semibold"
              >
                <i className="fa-solid fa-gavel mr-1.5" />
                Подтвердить
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            {suspects.map((s: any) => (
              <article
                key={s.id}
                onClick={() => setPending(s.id)}
                className="border border-[#2c2821] bg-[#16140f] rounded-xl p-5 cursor-pointer hover:border-[#b5553f] transition"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex-none w-[46px] h-[46px] rounded-full grid place-items-center border border-[#3a342a] bg-[#0f0e0c]">
                    <i className={`fa-solid ${s.icon || 'fa-user-secret'} text-[17px] text-[#a79d8b]`} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-['Playfair_Display'] text-[22px] font-bold leading-tight">
                      {s.name}
                    </div>
                    <div className="text-[13px] text-[#a79f93] mt-0.5">{s.role}</div>
                  </div>
                  <i className="fa-solid fa-gavel text-[#6f675a] mt-2" />
                </div>
                <p className="mt-3.5 font-['Playfair_Display'] italic text-[15px] leading-snug m-0">
                  «{s.description}»
                </p>
              </article>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}

export function CustomResultsScreen({
  state,
  myTeam,
  nickname,
  round
}: {
  state: any;
  myTeam: any;
  nickname: string;
  round: number;
}) {
  const res = state.lastResult || {};
  const elimId = res.eliminatedTeamId || res.eliminatedId;
  const nameOf = (id: string) =>
    (state.teams || []).find((t: any) => t.id === id)?.name ||
    (state.scenario?.suspects || []).find((s: any) => s.id === id)?.name ||
    '—';
  const iAmOut = !!myTeam && (state.eliminatedTeamIds || []).includes(myTeam.id);

  return (
    <div className="relative min-h-screen flex justify-center bg-[#0e0d0c] text-[#e8e2d6] overflow-hidden">
      <RainCanvas opacity={0.4} lightning />
      <main className="relative z-[2] flex flex-col justify-center w-full max-w-[480px] px-6 py-10 text-center">
        <div className="text-[12px] tracking-[.4em] uppercase text-[#8c7f74] mb-6">
          Итоги раунда {round}
        </div>

        {res.tie ? (
          <>
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[34px] leading-tight text-[#f1e9df] mb-4">
              Ничья
            </h1>
            <p className="text-[15px] text-[#a79f93]">Никто не выбыл — голоса разделились.</p>
          </>
        ) : elimId ? (
          <>
            <i className="fa-solid fa-user-slash text-[28px] text-[#b9a898] mb-5" />
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[36px] leading-tight text-[#f1e9df] mb-3">
              Выбыл{' '}
              <em className="text-[#c7654d] italic">{nameOf(elimId)}</em>
            </h1>
            {iAmOut && (
              <p className="font-['Cormorant_Garamond'] italic text-[17px] text-[#c7654d] mb-3">
                Это вы. Дальше — только наблюдение.
              </p>
            )}
            <p className="text-[14.5px] text-[#a79f93] max-w-[360px] mx-auto">
              Он не был убийцей. Его имя выбывает из списка, голосовать он больше не может,
              но видит всё, что происходит дальше.
            </p>
          </>
        ) : (
          <>
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[34px] leading-tight text-[#f1e9df] mb-4">
              Раунд завершён
            </h1>
            <p className="text-[15px] text-[#a79f93]">Смотрите на главный экран.</p>
          </>
        )}

        <div className="flex justify-center gap-2 mt-10">
          <span className="w-1.5 h-1.5 rounded-full bg-[#b0584a] animate-pulse" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#b0584a] animate-pulse" style={{ animationDelay: '.25s' }} />
          <span className="w-1.5 h-1.5 rounded-full bg-[#b0584a] animate-pulse" style={{ animationDelay: '.5s' }} />
        </div>
      </main>
    </div>
  );
}

export function CustomRevealScreen({
  state,
  myTeam,
  isKiller,
  hasRole
}: {
  state: any;
  myTeam: any;
  isKiller: boolean;
  hasRole: boolean;
}) {
  const known = !!myTeam?.suspectId && hasRole;

  return (
    <div className="relative min-h-screen flex justify-center bg-[#0e0d0c] text-[#e8e2d6] overflow-hidden">
      <RainCanvas opacity={0.4} lightning />
      <main className="relative z-[2] flex flex-col justify-center w-full max-w-[480px] px-7 py-10 text-center">
        <i className="fa-solid fa-user-secret text-[28px] text-[#b9a898] mb-7 opacity-85" />
        <div className="text-[12px] tracking-[.4em] uppercase text-[#8c7f74] mb-7">
          Ваша роль
        </div>

        {!known ? (
          <>
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[34px] leading-tight text-[#f1e9df] mb-5">
              Один из вас — убийца
            </h1>
            <p className="font-['Cormorant_Garamond'] italic text-[17px] text-[#9c8f84] mb-4">
              Смотрите на большой экран. Когда ведущий начнёт игру, вы узнаете свою роль.
            </p>
          </>
        ) : isKiller ? (
          <>
            <div className="inline-block px-3 py-1 rounded border border-[#b3261e] text-[#ff8a80] text-[10px] tracking-[.2em] uppercase mb-5">
              Секретно
            </div>
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[44px] leading-[1.05] text-[#f1e9df] mb-3">
              Вы — <em className="text-[#e0603a] italic">убийца</em>
            </h1>
            <p className="font-['Cormorant_Garamond'] italic text-[18px] text-[#a79f93] leading-snug max-w-[340px] mx-auto mb-8">
              Запутайте следствие. Отведите подозрения. Никто не должен узнать.
            </p>
            <div className="w-12 h-px bg-[#b3261e] mx-auto mb-6" />
            <p className="text-[13px] text-[#7d766b]">
              Никому не показывайте этот экран.
            </p>
          </>
        ) : (
          <>
            <div className="inline-block px-3 py-1 rounded border border-[#3fb39c] text-[#3fb39c] text-[10px] tracking-[.2em] uppercase mb-5">
              Мирный
            </div>
            <h1 className="font-['Cormorant_Garamond'] font-semibold text-[44px] leading-[1.05] text-[#f1e9df] mb-3">
              Вы <em className="text-[#3fb39c] italic">невиновны</em>
            </h1>
            <p className="font-['Cormorant_Garamond'] italic text-[18px] text-[#a79f93] leading-snug max-w-[340px] mx-auto mb-8">
              Найдите убийцу. Слушайте. Сравнивайте. Не верьте никому.
            </p>
            <div className="w-12 h-px bg-[#3fb39c] mx-auto mb-6" />
            <p className="text-[13px] text-[#7d766b]">
              Ваша задача — вычислить, кто лжёт.
            </p>
          </>
        )}

        <div className="flex justify-center gap-2 mt-10">
          <span className="w-1.5 h-1.5 rounded-full bg-[#b0584a] animate-pulse" />
          <span className="w-1.5 h-1.5 rounded-full bg-[#b0584a] animate-pulse" style={{ animationDelay: '.25s' }} />
          <span className="w-1.5 h-1.5 rounded-full bg-[#b0584a] animate-pulse" style={{ animationDelay: '.5s' }} />
        </div>
      </main>
    </div>
  );
}
