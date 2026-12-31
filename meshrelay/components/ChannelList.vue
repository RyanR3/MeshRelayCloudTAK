<template>
    <div>
        <div class='mr-tools'>
            <input
                v-model='search'
                class='form-control form-control-sm'
                type='text'
                placeholder='Filter channels…'
                aria-label='Filter channels'
            >
            <label title='Only channels with units or talk, that you transmit on or monitor, and radio (LMR) and Zello bridges that are connected'>
                <input
                    v-model='inUse'
                    type='checkbox'
                    @change='save(IN_USE_KEY, String(inUse))'
                >
                In use
            </label>
        </div>
        <div class='mr-hint mb-2'>
            Click a channel to transmit on it.
            <IconVolume
                :size='13'
                stroke='2'
            /> = monitor (listen only).
        </div>

        <div
            v-for='group in groups'
            :key='group.id'
            class='mb-1'
        >
            <button
                type='button'
                class='mr-agency'
                :aria-expanded='isOpen(group.id)'
                :data-agency='group.id'
                @click='toggle(group.id)'
            >
                <span class='mr-agency-line'>
                    <component
                        :is='isOpen(group.id) ? IconChevronDown : IconChevronRight'
                        :size='16'
                        stroke='2'
                        class='flex-shrink-0'
                    />
                    <span
                        class='mr-swatch'
                        :style='{ background: agencyColor(group.id) }'
                    />
                    <span class='mr-cut'>{{ group.name }}</span>
                    <span class='count'>{{ !isOpen(group.id) && group.monitored ? `${group.monitored} monitored · ` : '' }}{{ group.units }} on</span>
                </span>
                <template v-if='!isOpen(group.id)'>
                    <span
                        v-if='group.selected'
                        class='mr-agency-more mr-cut'
                    >TX: {{ group.selected }}</span>
                    <span
                        v-if='group.talkers'
                        class='mr-agency-more mr-cut mr-talker'
                    >{{ group.talkers }}</span>
                </template>
            </button>

            <template v-if='isOpen(group.id)'>
                <div
                    class='mr-ch allcall'
                    :class='{ tx: state.talkKey === allCallKey(group.id) }'
                    :title='`Transmit on every talkgroup of ${group.name}`'
                    :data-channel='allCallKey(group.id)'
                    @click='selectChannel(allCallKey(group.id))'
                >
                    <div class='mr-cut'>
                        <button
                            type='button'
                            class='mr-plain mr-ch-name'
                            :aria-pressed='state.talkKey === allCallKey(group.id)'
                        >
                            All Call
                        </button>
                        <span
                            v-if='state.talkKey === allCallKey(group.id)'
                            class='mr-tx-tag'
                        >TX</span>
                    </div>
                    <div class='mr-ch-sub'>
                        Every talkgroup at once
                    </div>
                </div>
                <div
                    v-if='!group.rows.length'
                    class='mr-hint px-2 py-1'
                >
                    No channels in use — untick "In use" to see all.
                </div>
                <div
                    v-for='c in group.rows'
                    :key='channelKey(c)'
                    class='mr-ch'
                    :class='{ tx: isSelected(c), talking: talkersOn(c).length, emergency: isEmergency(c) }'
                    :style='{ "--ch": channelColor(c) }'
                    :title='rowTitle(c)'
                    :data-channel='channelKey(c)'
                    @click='selectChannel(channelKey(c))'
                >
                    <div class='mr-cut'>
                        <span
                            v-if='isEmergency(c)'
                            class='mr-ch-name'
                        ><IconAlertTriangle
                            :size='14'
                            stroke='2'
                        /> {{ c.name }}</span>
                        <button
                            v-else
                            type='button'
                            class='mr-plain mr-ch-name'
                            :aria-pressed='isSelected(c)'
                        >
                            {{ c.name }}
                        </button>
                        <span
                            v-if='c.kind !== "talkgroup" && !isEmergency(c)'
                            class='mr-kind'
                        >{{ c.kind.replace('_', ' ') }}</span>
                        <span
                            v-if='!canTalk(c)'
                            class='mr-kind listen'
                        >listen only</span>
                        <span
                            v-if='isSelected(c)'
                            class='mr-tx-tag'
                        >TX</span>
                    </div>
                    <span class='mr-ch-units'>{{ isEmergency(c) ? '' : c.units ?? 0 }}</span>
                    <button
                        v-if='!isEmergency(c)'
                        type='button'
                        class='mr-mon'
                        :class='{ on: isMonitored(c) }'
                        title='Monitor (listen)'
                        :aria-label='`Monitor ${c.name}`'
                        :aria-pressed='isMonitored(c)'
                        @click.stop='toggleListen(c)'
                    >
                        <IconVolume
                            :size='16'
                            stroke='2'
                        />
                    </button>
                    <div class='mr-ch-sub mr-cut'>
                        <span
                            v-if='talkersOn(c).length'
                            class='mr-talker'
                        >{{ talkersOn(c).join(', ') }}</span>
                        <template v-else>
                            {{ detail(c) }}
                        </template>
                    </div>
                </div>
            </template>
        </div>
        <div
            v-if='!groups.length'
            class='mr-empty'
        >
            No channels
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, ref } from 'vue';
import { IconAlertTriangle, IconChevronDown, IconChevronRight, IconVolume } from '@tabler/icons-vue';
import { state, channelName, selectChannel, talkersOn, toggleListen } from '../lib/session.ts';
import { allCallKey, canTalk, channelColor, channelKey, EMERGENCY_CHANNEL } from '../lib/protocol.ts';
import { address, load, save } from '../lib/server.ts';
import { agencyColor, plural } from '../lib/texts.ts';
import type { Channel } from '../lib/protocol.ts';

const IN_USE_KEY = 'meshrelay-in-use';
const search = ref('');
const inUse = ref(load(IN_USE_KEY) !== 'false');

const isEmergency = (c: Channel) => c.channel === EMERGENCY_CHANNEL;
const isSelected = (c: Channel) => state.talkKey === channelKey(c);
const isMonitored = (c: Channel) => state.listen.includes(channelKey(c));

const groups = computed(() => {
    const wanted = search.value.trim().toLowerCase();
    return state.agencies.map((agency) => {
        const all = state.channels.filter((c) => c.agency === agency.id);
        const rows = all.filter((c) => {
            if (wanted && !c.name.toLowerCase().includes(wanted) && !agency.name.toLowerCase().includes(wanted)) return false;
            return !inUse.value || !!c.units || !!c.online || talkersOn(c).length > 0 || isSelected(c) || isMonitored(c);
        });
        return {
            ...agency,
            rows,
            units: all.reduce((sum, c) => sum + (c.units ?? 0), 0),
            // For the header, so that a closed agency hides nothing silently
            monitored: all.filter(isMonitored).length,
            selected: state.talkKey === allCallKey(agency.id) ? 'All Call' : all.find(isSelected)?.name,
            talkers: state.talks
                .filter((t) => t.agency === agency.id)
                .map((t) => `${t.user} · ${channelName(t.agency, t.channel)}`)
                .join(', '),
        };
        // An agency stays (with All Call) when it is merely quiet
    }).filter((group) => group.rows.length || (!wanted && inUse.value));
});

// Agencies start closed, the opened ones are remembered, and a search opens
// all. Kept per server; the address is fixed while on duty.
const OPEN_KEY = `meshrelay-open-agencies ${address.value}`;
const open = ref(loadOpen());

function loadOpen(): string[] {
    try {
        const saved: unknown = JSON.parse(load(OPEN_KEY) || '[]');
        return Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : [];
    } catch {
        return [];
    }
}

const isOpen = (id: string) => !!search.value.trim() || open.value.includes(id);

function toggle(id: string): void {
    if (search.value.trim()) return;
    open.value = open.value.includes(id) ? open.value.filter((other) => other !== id) : [...open.value, id];
    save(OPEN_KEY, JSON.stringify(open.value));
}

function rowTitle(c: Channel): string {
    if (isEmergency(c)) return 'Listen-only. Always heard. A unit with an active emergency talks here.';
    if (!canTalk(c)) return 'Listen only: this console may not talk here';
    if (c.kind === 'lmr') return 'Click to transmit here. Your talk goes out over a real radio';
    if (c.kind === 'zello') return 'Click to transmit here. Your talk goes out over Zello';
    return 'Click to transmit here';
}

function detail(c: Channel): string {
    if (isEmergency(c)) return 'Always heard';
    return [
        plural(c.units ?? 0, 'unit'),
        typeof c.listening === 'number' ? `${c.listening} listening${c.listen_radio ? ' + radio' : ''}` : '',
        isMonitored(c) ? 'monitoring' : '',
    ].filter(Boolean).join(' · ');
}
</script>
