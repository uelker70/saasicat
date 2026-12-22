<template>
    <!-- Around the whole application, the sign-in page included: an announced
         window is shown there too, and while the lock holds every page is the
         maintenance page. The payment return page stands outside: it asks the
         backend for nothing, and says what a former customer came to read. -->
    <router-view v-if="route.meta.outsideMaintenance" />
    <MaintenanceGate v-else :http="platformHttp" :api-base="API_BASE">
        <router-view />
    </MaintenanceGate>
</template>

<script setup lang="ts">
import { useRoute } from 'vue-router';
import MaintenanceGate from '@saasicat/ui-vue-tenant/MaintenanceGate.vue';

import { API_BASE, platformHttp } from './services/http';

const route = useRoute();
</script>
