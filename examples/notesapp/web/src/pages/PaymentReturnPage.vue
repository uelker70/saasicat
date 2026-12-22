<template>
    <main class="return-wrap bg-grey-2">
        <q-card class="return-card" flat bordered>
            <q-card-section class="text-center">
                <q-icon :name="shown.icon" size="42px" color="primary" />
                <h1 class="text-h5 q-mt-sm q-mb-sm">{{ shown.title }}</h1>
                <p class="q-mb-none">{{ shown.text }}</p>
            </q-card-section>

            <template v-if="demoPage">
                <q-separator />
                <q-card-section>
                    <div class="text-caption text-grey-7 q-mb-sm">
                        Demo only: the development gateway has no payment page of its own. This
                        button stands in for it.
                    </div>
                    <q-btn
                        color="primary"
                        class="full-width"
                        label="Pay the invoice"
                        unelevated
                        :loading="isPaying"
                        @click="pay(demoPage)"
                    />
                    <div v-if="hasFailed" class="text-negative q-mt-sm" role="alert">
                        The page could not be paid. If the backend was restarted since the link was
                        opened, the development gateway no longer knows the page: the link leads to
                        a new one 24 hours after this one was opened.
                    </div>
                </q-card-section>
            </template>
        </q-card>
    </main>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';

import { paymentReturnText } from '../payment-return';
import { payDemoPage } from '../services/demo-payment-page';

const route = useRoute();
const router = useRouter();

const shown = computed(() => paymentReturnText(route.query.state));

/** The page of the development gateway the link led to; no payment provider sets it. */
const demoPage = computed(() => {
    const page = route.query.dev_page;
    return typeof page === 'string' ? page : null;
});

const isPaying = ref(false);
const hasFailed = ref(false);

async function pay(pageRef: string): Promise<void> {
    isPaying.value = true;
    hasFailed.value = false;
    try {
        await payDemoPage(pageRef);
        // Where a provider sends the person once they paid.
        await router.replace({ query: { state: 'completed' } });
    } catch {
        hasFailed.value = true;
    } finally {
        isPaying.value = false;
    }
}
</script>

<style scoped>
.return-wrap {
    min-height: 100vh;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 16px;
}
.return-card {
    width: 380px;
    max-width: 92vw;
}
</style>
