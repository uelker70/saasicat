import type { RouteRecordRaw } from 'vue-router';
import MainLayout from '../layouts/MainLayout.vue';
import LoginPage from '../pages/LoginPage.vue';
import NotesPage from '../pages/NotesPage.vue';
import PlanPage from '../pages/PlanPage.vue';
import BillingPage from '../pages/BillingPage.vue';
import PaymentReturnPage from '../pages/PaymentReturnPage.vue';

export const routes: RouteRecordRaw[] = [
    { path: '/login', component: LoginPage, meta: { public: true } },
    // Where a payment link and the page at the gateway lead back to
    // (`config/saas.yaml#payments.invoicePaymentLink.returnUrl`). Whoever
    // arrives is a former customer without a sign-in, and may arrive while the
    // application is locked for maintenance: the platform sends them here then.
    {
        path: '/payment-return',
        component: PaymentReturnPage,
        meta: { public: true, outsideMaintenance: true },
    },
    {
        path: '/',
        component: MainLayout,
        children: [
            { path: '', redirect: '/notes' },
            { path: 'notes', component: NotesPage },
            { path: 'plan', component: PlanPage },
            { path: 'billing', component: BillingPage },
        ],
    },
    { path: '/:pathMatch(.*)*', redirect: '/notes' },
];
