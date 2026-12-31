<template>
    <div v-if='!unit'>
        Offline
    </div>
    <div v-else>
        <div class='mr-popup-title'>
            {{ unit.username }}
        </div>
        <div
            v-for='line in lines'
            :key='line'
            class='mr-popup-row'
        >
            {{ line }}
        </div>
        <div
            v-if='unit.status?.name'
            class='mr-popup-row'
        >
            Status <span class='mr-status'><i :style='{ background: statusColor(unit.status.code) }' />{{ unit.status.name }}</span>
        </div>
        <div class='mr-popup-actions'>
            <button
                v-if='row'
                type='button'
                class='mr-mini'
                @click='talkOnChannel'
            >
                Talk on channel
            </button>
            <button
                v-if='unit.direct'
                type='button'
                class='mr-mini'
                :class='{ on: isTarget }'
                @click='talkToUnit'
            >
                {{ isTarget ? 'Talking to unit' : 'Talk to unit' }}
            </button>
            <button
                v-if='row && row.channel !== EMERGENCY_CHANNEL'
                type='button'
                class='mr-mini'
                @click='toggleListen(row)'
            >
                {{ state.listen.includes(channelKey(row)) ? 'Stop monitoring' : 'Monitor' }}
            </button>
            <button
                type='button'
                class='mr-mini'
                @click='writeTo(toUnit(agency, user))'
            >
                Message
            </button>
            <BodycamButton
                :unit='unit'
                class='mr-mini'
            />
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import BodycamButton from './BodycamButton.vue';
import { state, agencyName, backToChannel, channelName, selectChannel, talkDirect, toggleListen } from '../lib/session.ts';
import { talkWindow } from '../lib/host.ts';
import { toUnit } from '../lib/messages.ts';
import { writeTo } from '../lib/unit-view.ts';
import { channelKey, EMERGENCY_CHANNEL } from '../lib/protocol.ts';
import { ago, assignedText, statusColor } from '../lib/texts.ts';

const props = defineProps<{ agency: string; user: string }>();

const unit = computed(() => state.units.find((u) => u.agency_id === props.agency && u.username === props.user));
const row = computed(() => state.channels.find((c) => c.agency === props.agency && c.channel === unit.value?.channel));
const isTarget = computed(() => state.direct?.agency === props.agency && state.direct.user === props.user);

const lines = computed(() => {
    const u = unit.value;
    if (!u) return [];
    const at = u.location;
    return [
        `${channelName(u.agency_id, u.channel)} · ${agencyName(u.agency_id)}`,
        u.account && u.account !== u.username ? `Signed in as ${u.account}` : '',
        u.assigned ? `Assigned to ${assignedText(u)}` : '',
        at ? `Position ${ago(at.at)}${at.acc ? ` · ±${Math.round(at.acc)} m` : ''}` : '',
        at?.speed ? `Moving ${Math.round(at.speed * 2.237)} mph, heading ${Math.round(at.heading ?? 0)}°` : '',
        at?.battery !== undefined ? `Battery ${at.battery}%` : '',
        at ? `${at.lat.toFixed(5)}, ${at.lon.toFixed(5)}` : '',
    ].filter(Boolean);
});

function talkOnChannel(): void {
    if (row.value) selectChannel(channelKey(row.value));
    talkWindow.open();
}

function talkToUnit(): void {
    if (isTarget.value) return backToChannel();
    talkDirect({ agency: props.agency, user: props.user });
    talkWindow.open();
}
</script>
