import { randomUUID } from 'node:crypto';
import type { PaymentProvider } from '../types.js';

export const stubProvider: PaymentProvider = {
  name: 'stub',

  async createPayment() {
    // В разработке сразу считаем платёж успешным, чтобы можно было
    // проверить пополнение и покупку сюжетов без реального провайдера.
    return {
      providerPaymentId: 'stub_' + randomUUID(),
      status: process.env.NODE_ENV === 'production' ? 'PENDING' : 'SUCCEEDED',
      confirmationUrl: null
    };
  },

  async getStatus() {
    return process.env.NODE_ENV === 'production' ? 'PENDING' : 'SUCCEEDED';
  },

  async parseWebhook(req) {
    if (process.env.NODE_ENV === 'production') return null;
    const { providerPaymentId, status } = req.body || {};
    if (typeof providerPaymentId !== 'string' || typeof status !== 'string') return null;
    return { providerPaymentId, status: status as any };
  }
};
