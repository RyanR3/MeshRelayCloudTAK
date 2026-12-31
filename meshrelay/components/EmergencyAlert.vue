<template>
    <div
        v-if='openEmergencies.length'
        ref='box'
        class='meshrelay mr-alert'
        role='alertdialog'
        aria-live='assertive'
        aria-labelledby='mr-alert-title'
    >
        <div
            id='mr-alert-title'
            class='mr-alert-title'
        >
            <span class='mr-white-dot' />
            {{ openEmergencies.length === 1 ? 'EMERGENCY' : `${openEmergencies.length} EMERGENCIES` }}
        </div>
        <div class='mr-alert-list'>
            <div
                v-for='e in openEmergencies'
                :key='emergencyKey(e)'
                class='mr-alert-card'
                :data-emergency='emergencyKey(e)'
            >
                <div class='mr-alert-head'>
                    <IconAlertTriangle
                        :size='18'
                        stroke='2'
                        class='flex-shrink-0'
                    />
                    <span class='mr-alert-unit text-break'>{{ e.user }}</span>
                    <span class='mr-alert-kind'>{{ kind(e) }}</span>
                </div>
                <div class='mr-alert-grid'>
                    <span>Agency</span><span>{{ emergencyAgency(e) }}</span>
                    <span>Channel</span><span>{{ e.tak ? 'TAK (no channel)' : channelName(e.agency, e.channel) }}</span>
                    <span>Raised</span><span>{{ raisedAt(e) }} ({{ age(e) }})</span>
                </div>
                <div class='mr-alert-actions'>
                    <button
                        type='button'
                        :disabled='!placeOf(e)'
                        @click='locate(e, box?.getBoundingClientRect().bottom)'
                    >
                        {{ placeOf(e) ? 'Locate unit' : 'No position' }}
                    </button>
                    <BodycamButton
                        :unit='unitOf(e)'
                    />
                    <button
                        type='button'
                        class='ack'
                        @click='acknowledge(emergencyKey(e))'
                    >
                        Acknowledge
                    </button>
                </div>
            </div>
        </div>
        <div
            v-if='!state.soundRunning'
            class='mr-alert-sound'
        >
            Alarm sound is blocked by the browser. Click anywhere on the page to enable it.
        </div>
    </div>
</template>

<script setup lang='ts'>
// In the middle of the screen until acknowledged, as on the Command page
import { useTemplateRef } from 'vue';
import { IconAlertTriangle } from '@tabler/icons-vue';
import BodycamButton from './BodycamButton.vue';
import { state, acknowledge, channelName } from '../lib/session.ts';
import { emergencyKey } from '../lib/emergencies.ts';
import { emergencyAgency, locate, openEmergencies, placeOf, raisedAt, unitOf } from '../lib/emergency-view.ts';
import { ago } from '../lib/texts.ts';
import type { Emergency } from '../lib/emergencies.ts';

const box = useTemplateRef<HTMLElement>('box');

function kind(e: Emergency): string {
    if (e.tak) return e.alert || 'TAK alert';
    return e.fromAgency ? 'MeshRelay emergency, other agency' : 'MeshRelay emergency';
}

function age(e: Emergency): string {
    void state.clock; // counts on
    return ago(e.at);
}
</script>
