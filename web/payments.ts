import { api } from './api';

export type Payment = {
  id: string;
  purpose: 'TOPUP' | 'SCENARIO';
  scenarioId: string | null;
  amount: number;
  currency: string;
  status: 'PENDING' | 'WAITING_FOR_CAPTURE' | 'SUCCEEDED' | 'CANCELED' | 'REFUNDED';
  confirmationUrl: string | null;
  createdAt: string;
  paidAt: string | null;
};

const newIdempotencyKey = () => {
  try {
    if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  } catch {}
  return `k-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
};

export const createTopUp = (amountKopecks: number, idempotencyKey?: string) =>
  api<Payment>('/api/payments', {
    method: 'POST',
    body: JSON.stringify({
      purpose: 'TOPUP',
      amount: amountKopecks,
      idempotencyKey: idempotencyKey || newIdempotencyKey()
    })
  });

export const createScenarioPayment = (scenarioId: string, idempotencyKey?: string) =>
  api<Payment>('/api/payments', {
    method: 'POST',
    body: JSON.stringify({
      purpose: 'SCENARIO',
      scenarioId,
      idempotencyKey: idempotencyKey || newIdempotencyKey()
    })
  });

export const getPayment = (id: string) => api<Payment>(`/api/payments/${id}`);

export const buyScenarioWithBalance = (scenarioId: string) =>
  api<{ ok: true; balance: number }>(`/api/scenarios/${scenarioId}/buy`, { method: 'POST' });

export const redirectToConfirmation = (p: Payment) => {
  if (p.confirmationUrl) window.location.href = p.confirmationUrl;
};
