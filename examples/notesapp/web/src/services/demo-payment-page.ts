// DEMO ONLY — pays a page of the development gateway, which has none of its own
// to show (`src/payments/demo-payment-page.controller.ts`). With a payment
// provider the person pays on the provider's page, and this file is not needed.

import { api } from './http';

export async function payDemoPage(pageRef: string): Promise<void> {
    await api.post(`/demo/payment-pages/${encodeURIComponent(pageRef)}/pay`);
}
