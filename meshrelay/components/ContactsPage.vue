<template>
    <div class='d-flex flex-column w-100 h-100'>
        <div class='mr-contacts-tak'>
            <MenuContacts />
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
import { computed, ref } from 'vue';
import MenuContacts from '../../../src/plugins/contacts/MenuContacts.vue';
import UnitRow from './UnitRow.vue';
import { state } from '../lib/session.ts';
import { unitKey } from '../lib/units-map.ts';

const search = ref('');
const message = ref('');

const units = computed(() => state.units
    .filter((u) => u.username.toLowerCase().includes(search.value.trim().toLowerCase()))
    .toSorted((a, b) => a.username.localeCompare(b.username, undefined, { sensitivity: 'base' })));
</script>
