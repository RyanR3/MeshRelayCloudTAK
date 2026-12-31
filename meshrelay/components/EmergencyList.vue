<template>
    <section
        class='mr-emergencies'
        :class='{ open: openEmergencies.length }'
    >
        <div class='mr-title border-top'>
            Emergencies
        </div>
        <div
            v-if='!list.length'
            class='mr-empty'
        >
            No active emergencies
        </div>
        <div
            v-for='e in list'
            :key='emergencyKey(e)'
            class='mr-emergency'
            :class='{ active: e.active && !e.acked }'
        >
            <div class='mr-emergency-head'>
                <span class='text-break'><IconAlertTriangle
                    v-if='e.active'
                    :size='14'
                    stroke='2'
                /> {{ e.user }}</span>
                <span>{{ e.active ? (e.acked ? 'ACKNOWLEDGED' : 'ACTIVE') : 'Cleared' }}</span>
            </div>
            <div class='mr-hint'>
                {{ detail(e) }}
            </div>
            <div class='d-flex flex-wrap gap-2 mt-2'>
                <button
                    type='button'
                    class='mr-mini'
                    @click='locate(e)'
                >
                    Locate
                </button>
                <button
                    v-if='!e.tak'
                    type='button'
                    class='mr-mini'
                    @click='selectChannel(channelKey(e))'
                >
                    Talk on channel
                </button>
                <button
                    v-if='unitOf(e)?.direct'
                    type='button'
                    class='mr-mini'
                    :class='{ on: isTarget(e) }'
                    @click='isTarget(e) ? backToChannel() : talkDirect({ agency: e.agency, user: e.user })'
                >
                    {{ isTarget(e) ? 'Talking to unit' : 'Talk to unit' }}
                </button>
                <BodycamButton
                    :unit='unitOf(e)'
                    class='mr-mini'
                />
                <button
                    v-if='isOpen(e)'
                    type='button'
                    class='mr-mini'
                    @click='acknowledge(emergencyKey(e))'
                >
                    Acknowledge
                </button>
                <button
                    v-if='!e.active'
                    type='button'
                    class='mr-mini'
                    @click='dismiss(emergencyKey(e))'
                >
                    Dismiss
                </button>
            </div>
        </div>
    </section>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import { IconAlertTriangle } from '@tabler/icons-vue';
import BodycamButton from './BodycamButton.vue';
import { state, acknowledge, backToChannel, channelName, dismiss, selectChannel, talkDirect } from '../lib/session.ts';
import { emergencyKey, isOpen } from '../lib/emergencies.ts';
import { emergencyAgency, locate, openEmergencies, raisedAt, unitOf } from '../lib/emergency-view.ts';
import { channelKey } from '../lib/protocol.ts';
import { ago } from '../lib/texts.ts';
import type { Emergency } from '../lib/emergencies.ts';

const list = computed(() => state.emergencies.toSorted((a, b) => Number(b.active) - Number(a.active) || b.at - a.at));

const isTarget = (e: Emergency) => state.direct?.agency === e.agency && state.direct.user === e.user;

function detail(e: Emergency): string {
    void state.clock; // counts on
    return [e.tak ? e.alert || 'TAK alert' : channelName(e.agency, e.channel), emergencyAgency(e), `${raisedAt(e)} (${ago(e.at)})`].join(' · ');
}
</script>
