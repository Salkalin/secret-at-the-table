import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { Btn } from '../ui';
import { formatRub } from '../account';

type Scen = {
  id: string;
  title: string;
  description: string;
  icon: string;
  price?: number;
  rounds?: number;
  isLocked?: boolean;
};

type SessionRow = {
  id: string;
  code: string;
  scenario: string;
  status: string;
  createdAt: string;
};

const SCENARIO_META: Record<
  string,
  { icon: string; color: string; tag: string; no: string; soon?: boolean }
> = {
  dinner: { icon: 'fa-utensils', color: '#e0603a', tag: 'Отравление', no: '017' },
  manor: { icon: 'fa-chess-rook', color: '#3fb39c', tag: 'Запертая комната', no: '042' },
  theatre: { icon: 'fa-masks-theater', color: '#e3b04b', tag: 'Премьера', no: '088' }
};

const RANDOM_META = {
  icon: 'fa-dice',
  color: '#f2a541',
  tag: 'Сюрприз',
  no: '???'
};

export default function Host() {
  const [scens, setScens] = useState<Scen[]>([]);
  const [selected, setSelected] = useState<string>('random');
  const [sessions, setSessions] = useState<SessionRow[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    // Автоподстановка выбранного на лендинге дела
    const preferred = sessionStorage.getItem('preferred_case');
    if (preferred) {
      setSelected(preferred);
      sessionStorage.removeItem('preferred_case');
    }
  }, []);

  useEffect(() => {
    api<Scen[]>('/api/scenarios').then(setScens);
    loadSessions();
  }, []);

  const loadSessions = () =>
    api<SessionRow[]>('/api/host/sessions')
      .then(setSessions)
      .catch(() => (location.href = '/'));

  const openScreen = (r: { code: string; hostKey: string }) => {
    // Ключ ведущего передаём во фрагменте: он не уходит на сервер в HTTP-запросах.
    location.href = `/screen/${r.code}#k=${encodeURIComponent(r.hostKey)}`;
  };

  async function createSession() {
    if (busy) return;
    setBusy(true);
    try {
      let scenarioId = selected;
      if (scenarioId === 'random') {
        const available = scens.filter(s => !s.isLocked);
        const pick = available[Math.floor(Math.random() * available.length)];
        scenarioId = pick?.id || 'dinner';
      }
      const r = await api<{ code: string; hostKey: string }>('/api/host/sessions', {
        method: 'POST',
        body: JSON.stringify({ scenarioId })
      });
      openScreen(r);
    } catch (e) {
      setBusy(false);
      alert('Ошибка: не удалось создать сессию');
    }
  }

  async function logout() {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch {}
    location.href = '/';
  }

  async function buyScenario(card: { id: string; price?: number }) {
    if (busy) return;
    setBusy(true);
    try {
      await api(`/api/scenarios/${card.id}/buy`, { method: 'POST' });
      const fresh = await api<Scen[]>('/api/scenarios');
      setScens(fresh);
      setSelected(card.id);
    } catch (e: any) {
      alert(
        e?.message === 'insufficient_funds'
          ? 'Недостаточно средств на балансе. Пополните баланс в профиле на главной.'
          : 'Не удалось открыть сюжет. Попробуйте позже.'
      );
    } finally {
      setBusy(false);
    }
  }

  const allCards = [
    { id: 'random', title: 'Случайное дело', description: 'Пусть решит жребий следствия. Вы узнаете дело, когда откроете папку.', price: 0, rounds: 4, ...RANDOM_META, isLocked: false },
    ...scens.map(s => ({
      id: s.id,
      title: s.title,
      description: s.description,
      price: s.price ?? 0,
      rounds: s.rounds ?? 4,
      ...(SCENARIO_META[s.id] || RANDOM_META),
      // Приоритет: явный isLocked с бэкенда, иначе старый soon из мета
      isLocked: s.isLocked || (SCENARIO_META[s.id] || RANDOM_META).soon === true
    }))
  ];

  return (
    <div className="min-h-screen p-6 md:p-8 max-w-[1200px] mx-auto">
      <div className="flex justify-between items-center gap-4 pb-5 mb-10 border-b border-line flex-wrap">
        <div>
          <div className="text-[11px] tracking-[0.2em] uppercase text-accent mb-1">
            Панель ведущего
          </div>
          <h1 className="font-serif text-4xl text-text font-semibold m-0">
            Выберите дело
          </h1>
        </div>
        <Btn onClick={logout}>Выйти</Btn>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-10">
        {allCards.map(card => {
          const isSel = selected === card.id;
          return (
            <button
  key={card.id}
  disabled={busy}
  onClick={() => {
    if (card.isLocked) void buyScenario(card);
    else setSelected(card.id);
  }}
  className={
    'relative text-left rounded-[18px] p-6 min-h-[260px] flex flex-col transition overflow-hidden border ' +
    (card.isLocked
      ? 'border-line cursor-pointer'
      : isSel
      ? 'border-transparent'
      : 'border-line hover:-translate-y-1')
  }
  style={{
    background: isSel && !card.isLocked
      ? `linear-gradient(180deg, ${card.color}22, rgba(16,10,8,.94))`
      : 'linear-gradient(180deg, rgba(30,19,15,.9), rgba(16,10,8,.92))',
    boxShadow: isSel && !card.isLocked ? `0 18px 50px -20px ${card.color}` : 'none'
  }}
>
              {isSel && (
                <span
                  className="absolute left-0 right-0 top-0 h-[3px]"
                  style={{ background: card.color }}
                />
              )}

              <div className="flex justify-between items-center mb-auto">
                <span className="text-[11px] tracking-[0.18em] uppercase text-muted">
                  Дело №{card.no}
                </span>
                <span
                  className="w-12 h-12 rounded-xl grid place-items-center border border-line"
                  style={{ background: 'rgba(255,255,255,.04)' }}
                >
                  <i
                    className={`fa-solid ${card.icon} text-lg`}
                    style={{ color: card.color }}
                  />
                </span>
              </div>

              <h3 className="font-serif text-[26px] leading-tight text-text font-semibold m-0 mt-8 mb-2">
                {card.title}
              </h3>
              <p className="text-[13.5px] leading-snug text-[#b9a898] m-0 mb-4">
                {card.description}
              </p>
              <div className="flex gap-1.5 flex-wrap">
                <span className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 text-[#cdbca8] border border-line">
                  {card.tag}
                </span>
                <span className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 text-[#cdbca8] border border-line">
                  {card.rounds} раунда
                </span>
              </div>

              {isSel && (
                <span
                  className="absolute right-4 bottom-4 w-6 h-6 rounded-full grid place-items-center"
                  style={{ background: card.color }}
                >
                  <i className="fa-solid fa-check text-[#140c09] text-[11px]" />
                </span>
              )}
              {card.isLocked && (
  <div className="absolute inset-0 bg-black/75 rounded-[18px] flex items-center justify-center z-10">
    <div className="text-center px-4">
      <i className="fa-solid fa-lock text-2xl text-accent mb-2" />
      <div className="font-serif text-lg text-text">
        {card.price ? formatRub(card.price) : 'Закрыто'}
      </div>
      <div className="text-xs text-muted mt-1">
        Нажмите, чтобы купить сюжет
      </div>
    </div>
  </div>
)}
            </button>
          );
        })}
      </div>

    <div className="flex justify-between items-center gap-5 flex-wrap pt-6 border-t border-line mb-10">
      <p className="text-[14px] leading-snug text-muted max-w-[460px] m-0">
        Обсуждайте улики вместе. Когда будете уверены — выдвигайте обвинение.
        Ошибётесь, и убийца уйдёт безнаказанным.
      </p>
      <div className="flex gap-3 flex-wrap">

        <button
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api<{ code: string; hostKey: string }>('/api/host/sessions', {
                method: 'POST',
                body: JSON.stringify({ isCustom: true })
              });
              openScreen(r);
            } catch {
              setBusy(false);
              alert('Не удалось создать конструктор');
            }
          }}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl border border-[#3fb39c] text-[#3fb39c] font-bold text-[15px] inline-flex items-center gap-2.5 hover:bg-[#3fb39c]/10 disabled:opacity-40 transition"
        >
          Создать своё <i className="fa-solid fa-feather-pointed" />
        </button>

        <button
          onClick={async () => {
            setBusy(true);
            try {
              const r = await api<{ code: string; hostKey: string }>('/api/host/sessions', {
                method: 'POST',
                body: JSON.stringify({ scenarioId: 'dinner', isDemo: true })
              });
              openScreen(r);
            } catch {
              setBusy(false);
              alert('Не удалось создать демо-сессию');
            }
          }}
          disabled={busy}
          className="px-6 py-3.5 rounded-xl border border-accent text-accent font-bold text-[15px] inline-flex items-center gap-2.5 hover:bg-accent/10 disabled:opacity-40 transition"
        >
          Демо-режим <i className="fa-solid fa-eye" />
        </button>
        <button
          onClick={createSession}
          disabled={busy || scens.length === 0}
          className="px-6 py-3.5 rounded-xl bg-accent text-white font-bold text-[15px] inline-flex items-center gap-2.5 hover:opacity-90 disabled:opacity-40 transition"
        >
          {busy ? 'Создание…' : 'Открыть дело'}
          <i className="fa-solid fa-arrow-right" />
        </button>
      </div>
    </div>
    </div>
  );
}