import { useEffect, useRef, useState } from 'react';
import { useAccount, formatRub, fullName, initials } from '../account';
import { createTopUp, redirectToConfirmation } from '../payments';
import { api } from '../api';

type Props = {
  onLogin: () => void;
};

const TOPUP_PRESETS = [100_00, 300_00, 500_00, 1_000_00];

export default function ProfileMenu({ onLogin }: Props) {
  const { me, loading, refresh, logout } = useAccount();
  const [open, setOpen] = useState(false);
  const [topupOpen, setTopupOpen] = useState(false);
  const [amount, setAmount] = useState(500_00);
  const [payBusy, setPayBusy] = useState(false);
  const [payMsg, setPayMsg] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    refresh();
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, refresh]);

  async function pay() {
    setPayBusy(true);
    setPayMsg('');
    try {
      const payment = await createTopUp(amount);
      if (payment.confirmationUrl) {
        redirectToConfirmation(payment);
        return;
      }
      await refresh();
      if (payment.status === 'SUCCEEDED') {
        setTopupOpen(false);
        setPayMsg('');
        setOpen(false);
      } else {
        setPayMsg('Платёж создан и ожидает подтверждения провайдера.');
      }
    } catch (e: any) {
      setPayMsg(
        e?.message === 'bad_amount'
          ? 'Некорректная сумма'
          : 'Не удалось создать платёж. Попробуйте позже.'
      );
    } finally {
      setPayBusy(false);
    }
  }

  if (loading) return null;

  if (!me) {
    return (
      <div className="fixed top-4 right-4 md:top-6 md:right-8 z-30">
        <button
          onClick={onLogin}
          className="px-4 py-2.5 rounded-xl border border-lnd-line bg-[rgba(22,14,11,.82)] backdrop-blur-md text-lnd-cream font-semibold text-sm inline-flex items-center gap-2.5 hover:border-lnd-amber/50 transition"
        >
          <i className="fa-solid fa-user text-lnd-amber text-[13px]" />
          Войти
        </button>
      </div>
    );
  }

  const name = fullName(me);
  const avatar = (size: string, text: string) => (
    <span
      className={`${size} shrink-0 rounded-full grid place-items-center font-bold text-[#1a0f0a] ${text}`}
      style={{ background: 'linear-gradient(135deg, #f2a541, #e0603a)' }}
    >
      {initials(me)}
    </span>
  );

  return (
    <div ref={ref} className="fixed top-4 right-4 md:top-6 md:right-8 z-30">
      <button
        onClick={() => setOpen(o => !o)}
        className={
          'pl-1.5 pr-3.5 py-1.5 rounded-full border bg-[rgba(22,14,11,.82)] backdrop-blur-md inline-flex items-center gap-2.5 transition ' +
          (open ? 'border-lnd-amber/50' : 'border-lnd-line hover:border-lnd-amber/50')
        }
      >
        {avatar('w-8 h-8', 'text-[12px]')}
        <span className="hidden sm:block max-w-[180px] truncate text-sm font-semibold text-lnd-cream">{name}</span>
        <i className={'fa-solid fa-chevron-down text-[10px] text-lnd-muted transition-transform ' + (open ? 'rotate-180' : '')} />
      </button>

      {open && (
        <div className="absolute right-0 mt-2.5 w-[min(320px,calc(100vw-32px))] rounded-[18px] border border-lnd-line bg-[#1a110d]/95 backdrop-blur-md shadow-[0_30px_80px_-24px_rgba(0,0,0,.9)] p-2.5">
          <div className="flex items-center gap-3 px-2.5 py-2.5">
            {avatar('w-11 h-11', 'text-[15px]')}
            <div className="min-w-0">
              <div className="text-[15px] font-semibold text-lnd-cream truncate">{name}</div>
              <div className="text-[12.5px] text-lnd-muted truncate">{me.email}</div>
            </div>
          </div>

          <div className="h-px bg-lnd-line my-2" />

          <div className="px-2.5 pt-1.5 pb-2 text-[11px] tracking-[.18em] uppercase text-lnd-muted font-semibold">
            Счёт списания
          </div>
          <div className="flex items-center gap-3 px-3.5 py-3 rounded-xl bg-white/[.04] border border-lnd-line">
            <i className="fa-solid fa-wallet text-lnd-amber text-[14px]" />
            <span className="text-[14px] text-lnd-text">Персональный счёт</span>
            <span className="ml-auto text-[14px] font-semibold text-lnd-cream tabular-nums">{formatRub(me.balance)}</span>
          </div>
          <button
            type="button"
            onClick={() => {
              setPayMsg('');
              setTopupOpen(true);
              setOpen(false);
            }}
            className="w-full mt-2.5 px-5 py-3.5 rounded-xl font-bold text-[15px] text-[#1a0f0a] inline-flex items-center justify-center gap-2.5 hover:brightness-110 transition shadow-[0_10px_30px_-12px_rgba(224,96,58,.8)]"
            style={{ background: 'linear-gradient(135deg, #f2a541, #e0603a)' }}
          >
            Пополнить баланс
          </button>

          <div className="h-px bg-lnd-line my-2.5" />

          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await logout();
            }}
            className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-[14px] text-lnd-text hover:bg-white/[.05] transition"
          >
            <i className="fa-solid fa-arrow-right-from-bracket w-4 text-lnd-muted" />
            Выйти
          </button>

          <button
            type="button"
            onClick={async () => {
              setOpen(false);
              await api('/api/auth/logout-all', { method: 'POST' }).catch(() => {});
              await logout();
            }}
            className="w-full flex items-center gap-3 px-2.5 py-2.5 rounded-xl text-[13px] text-lnd-muted hover:bg-white/[.05] hover:text-lnd-cream transition"
          >
            <i className="fa-solid fa-right-from-bracket w-4 text-lnd-muted" />
            Выйти со всех устройств
          </button>
        </div>
      )}

      {topupOpen && (
        <div className="fixed inset-0 z-40 bg-black/70 backdrop-blur-sm grid place-items-center p-4">
          <div className="w-full max-w-md rounded-[20px] border border-lnd-line bg-[#1a110d] p-6 text-lnd-text">
            <div className="flex items-start justify-between gap-4 mb-5">
              <div>
                <div className="text-[11px] tracking-[.2em] uppercase text-lnd-amber font-semibold">
                  Пополнение
                </div>
                <h3 className="font-serif text-3xl text-lnd-cream mt-1 mb-0">
                  Баланс
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTopupOpen(false)}
                className="w-9 h-9 rounded-full border border-lnd-line text-lnd-muted hover:text-lnd-cream"
              >
                <i className="fa-solid fa-xmark" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2 mb-4">
              {TOPUP_PRESETS.map(v => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setAmount(v)}
                  className={
                    'px-4 py-3 rounded-xl border text-sm font-semibold transition ' +
                    (amount === v
                      ? 'border-lnd-amber bg-lnd-amber/15 text-lnd-cream'
                      : 'border-lnd-line text-lnd-muted hover:border-lnd-amber/50')
                  }
                >
                  {formatRub(v)}
                </button>
              ))}
            </div>

            <label className="block mb-4">
              <span className="text-[12px] text-lnd-muted">Своя сумма, ₽</span>
              <input
                type="number"
                min={100}
                step={100}
                value={Math.round(amount / 100)}
                onChange={e =>
                  setAmount(Math.max(100, Number(e.target.value) || 100) * 100)
                }
                className="mt-1.5 w-full px-4 py-3 rounded-xl bg-white/[.04] border border-lnd-line text-lnd-cream outline-none focus:border-lnd-amber"
              />
            </label>

            {payMsg && (
              <div className="text-[13px] text-amber-300 mb-3">{payMsg}</div>
            )}

            <button
              type="button"
              onClick={pay}
              disabled={payBusy}
              className="w-full px-6 py-4 rounded-xl bg-lnd-amber text-[#1a0f0a] font-bold disabled:opacity-50"
            >
              {payBusy ? 'Создаём платёж…' : `Пополнить на ${formatRub(amount)}`}
            </button>
            <p className="text-[11.5px] text-lnd-muted mt-3 mb-0">
              В production оплата проходит через платёжного провайдера. В dev-режиме
              баланс пополняется сразу.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
