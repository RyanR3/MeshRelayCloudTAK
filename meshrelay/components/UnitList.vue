<template>
    <div>
        <div class='mr-tools'>
            <input
                v-model='search'
                class='form-control form-control-sm'
                type='text'
                placeholder='Search units…'
                aria-label='Search units'
            >
            <select
                v-model='sort'
                class='form-select form-select-sm w-auto'
                aria-label='Sort units'
            >
                <option value='name'>
                    A–Z
                </option>
                <option value='channel'>
                    Channel
                </option>
                <option value='recent'>
                    Last position
                </option>
                <option value='status'>
                    Status
                </option>
            </select>
        </div>
        <div
            v-if='message'
            class='mr-notice mb-2'
            role='status'
        >
            {{ message }}
        </div>
        <div class='mr-tools mb-1'>
            <label>
                <input
                    v-model='showOnMap'
                    type='checkbox'
                >
                Show MeshRelay units on the map
            </label>
            <button
                v-if='showOnMap && located'
                type='button'
                class='mr-mini ms-auto'
                title='Zoom to every unit'
                @click='map.fitAll()'
            >
                Fit all
            </button>
        </div>
        <div class='mr-hint mb-2'>
            {{ located || !showOnMap
                ? 'The dots are drawn in this browser only. Nothing is sent to the TAK server.'
                : 'No unit positions yet. Units appear when their app shares its location with dispatch (Settings → Share location with dispatch).' }}
        </div>

        <div
            v-if='units.length && takUnits.length'
            class='mr-section'
        >
            MeshRelay
        </div>
        <UnitRow
            v-for='u in units'
            :key='`${u.agency_id}|${u.username}`'
            :unit='u'
            @nowhere='tell'
        />

        <template v-if='takUnits.length'>
            <div class='mr-section'>
                TAK users ({{ takUnits.length }})
            </div>
            <div
                v-for='t in takUnits'
                :key='t.uid'
                class='mr-unit'
                :class='{ stale: t.stale }'
                @click='show(t)'
            >
                <div class='mr-avatar tak'>
                    {{ t.callsign.charAt(0).toUpperCase() }}
                </div>
                <div style='min-width: 0'>
                    <div class='mr-cut'>
                        <button
                            type='button'
                            class='mr-plain mr-unit-name'
                            title='Show on the map'
                        >
                            {{ t.callsign }}
                        </button>
                        <span class='mr-tak-tag ms-1'>TAK</span>
                    </div>
                    <div class='mr-unit-meta mr-cut'>
                        {{ [[t.group, t.role].filter(Boolean).join(' · ') || 'TAK user', state.me?.agency ? '' : agencyName(t.agency)].filter(Boolean).join(' · ') }}
                    </div>
                </div>
                <div class='mr-unit-right'>
                    <span
                        v-if='t.battery'
                        :class='{ "mr-low": t.battery <= 20 }'
                    >{{ t.battery }}% · </span>{{ ago(t.at) }}
                    <div class='mr-unit-actions'>
                        <button
                            type='button'
                            class='mr-mini'
                            @click.stop='writeTo(toTakUser(t.agency, t.uid, t.callsign, t.source))'
                        >
                            Message
                        </button>
                    </div>
                </div>
            </div>
        </template>
        <div
            v-if='!units.length && !takUnits.length'
            class='mr-empty'
        >
            No units online
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, ref } from 'vue';
import UnitRow from './UnitRow.vue';
import { state, agencyName, channelName } from '../lib/session.ts';
import { map } from '../lib/host.ts';
import { toTakUser } from '../lib/messages.ts';
import { writeTo } from '../lib/unit-view.ts';
import { hasPosition, showOnMap } from '../lib/units-map.ts';
import { ago, assignedText } from '../lib/texts.ts';
import type { TakUnit, Unit } from '../lib/protocol.ts';

const search = ref('');
const sort = ref<'name' | 'channel' | 'recent' | 'status'>('name');
const message = ref('');

const byName = (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base' });
const has = (...texts: (string | undefined)[]) => {
    const wanted = search.value.trim().toLowerCase();
    return !wanted || texts.some((text) => text?.toLowerCase().includes(wanted));
};

const units = computed(() => state.units
    .filter((u) => has(u.username, u.account, assignedText(u), channelName(u.agency_id, u.channel)))
    .toSorted((a, b) => {
        const order = {
            name: () => 0,
            channel: () => (a.agency_id + a.channel).localeCompare(b.agency_id + b.channel, undefined, { numeric: true }),
            recent: () => positionAt(b) - positionAt(a),
            status: () => (a.status?.code ?? 99) - (b.status?.code ?? 99),
        }[sort.value]();
        return order || byName(a.username, b.username);
    }));

const takUnits = computed(() => state.takUnits
    .filter((t) => has(t.callsign, t.group))
    .toSorted((a, b) => byName(a.callsign, b.callsign)));

const located = computed(() => state.units.some(hasPosition));
const positionAt = (u: Unit) => (u.location ? Date.parse(u.location.at) : 0);
function show(t: TakUnit): void {
    map.show(t.lat, t.lon);
}

function tell(text: string): void {
    message.value = text;
    setTimeout(() => { message.value = ''; }, 3000);
}
</script>
