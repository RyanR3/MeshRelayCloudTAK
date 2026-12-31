<template>
    <div class='d-flex flex-column w-100 h-100'>
        <div class='mr-contacts-tak'>
            <TakContacts />
        </div>
        <section
            v-if='state.status === "on"'
            class='meshrelay mr-contacts'
        >
            <div class='mr-title border-top'>
                MeshRelay units
                <span class='mr-count'>{{ state.units.length }}</span>
            </div>
            <div class='mr-contacts-list'>
                <input
                    v-if='state.units.length > 10'
                    v-model='search'
                    class='form-control form-control-sm mb-2'
                    type='text'
                    placeholder='Search units…'
                    aria-label='Search units'
                >
                <div class='mr-hint mb-1'>
                    {{ message || 'These are not TAK contacts: no chat. Click one to find it on the map, or talk to it.' }}
                </div>
                <UnitRow
                    v-for='u in units'
                    :key='unitKey(u)'
                    :unit='u'
                    @nowhere='message = $event'
                />
                <div
                    v-if='!units.length'
                    class='mr-empty'
                >
                    No units online
                </div>
            </div>
        </section>
    </div>
</template>

<script setup lang='ts'>
import { computed, defineAsyncComponent, h, ref } from 'vue';
import type { Component } from 'vue';
import { loadRouteLocation, useRouter } from 'vue-router';
import UnitRow from './UnitRow.vue';
import { state } from '../lib/session.ts';
import { unitKey } from '../lib/units-map.ts';
import { TAK_CONTACTS_ROUTE } from '../lib/contacts.ts';

const router = useRouter();

/** CloudTAK's own Contacts page, as its router has it */
const TakContacts = defineAsyncComponent({
    loader: async () => {
        const { matched } = await loadRouteLocation(router.resolve({ name: TAK_CONTACTS_ROUTE }));
        return matched.at(-1)?.components?.default as Component;
    },
    errorComponent: () => h('div', { class: 'meshrelay mr-empty' }, 'CloudTAK\'s contacts could not be shown here. Go off duty to open them from the menu.'),
});

const search = ref('');
const message = ref('');

const units = computed(() => state.units
    .filter((u) => u.username.toLowerCase().includes(search.value.trim().toLowerCase()))
    .toSorted((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' })));
</script>
