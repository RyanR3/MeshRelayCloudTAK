<template>
    <div class='mr-log-table'>
        <table v-if='rows.length'>
            <thead>
                <tr>
                    <th class='time'>
                        Time
                    </th>
                    <th>Channel</th>
                    <th class='unit'>
                        Unit
                    </th>
                    <th class='length'>
                        Length
                    </th>
                    <th class='play' />
                </tr>
            </thead>
            <tbody>
                <template
                    v-for='e in rows'
                    :key='e.id'
                >
                    <tr
                        :data-log='e.id'
                        :class='{ live: e.live, emergency: e.emergency, more: e.transcribing || e.transcript }'
                    >
                        <td>{{ clockTime(e.start) }}</td>
                        <td
                            class='channel'
                            :title='channel(e)'
                        >
                            {{ channel(e) }}
                        </td>
                        <td>
                            <button
                                type='button'
                                class='mr-plain mr-log-unit'
                                :title='`${e.user}: show on the map`'
                                @click='showUnit(e.agency, e.user)'
                            >
                                {{ e.user }}
                            </button>
                        </td>
                        <td
                            :colspan='replayKey(e) ? 1 : 2'
                            :title='what(e)'
                        >
                            <IconAlertTriangle
                                v-if='e.emergency === "raised"'
                                :size='14'
                                stroke='2'
                            />
                            {{ what(e) }}
                        </td>
                        <td v-if='replayKey(e)'>
                            <ReplayButton
                                :play-key='replayKey(e)'
                                label='Replay'
                                @click='replayEntry(e)'
                            />
                        </td>
                    </tr>
                    <tr
                        v-if='e.transcribing || e.transcript'
                        class='transcript'
                    >
                        <td />
                        <td
                            v-if='e.transcribing'
                            colspan='4'
                        >
                            <i>transcribing…</i>
                        </td>
                        <td
                            v-else
                            colspan='4'
                            title='Machine transcript: may contain mistakes'
                        >
                            {{ e.transcript }}
                        </td>
                    </tr>
                </template>
            </tbody>
        </table>
        <div
            v-else
            class='mr-empty'
        >
            Transmissions on your channels appear here, with replay.
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed, watch } from 'vue';
import { IconAlertTriangle } from '@tabler/icons-vue';
import ReplayButton from './ReplayButton.vue';
import { state, agencySuffix, channelName } from '../lib/session.ts';
import { heardOnly, radioLog } from '../lib/radio-log.ts';
import type { LogEntry } from '../lib/radio-log.ts';
import { showUnit } from '../lib/unit-view.ts';
import { findOutIfAvailable, replayEntry, replayKey } from '../lib/recordings.ts';
import { clockTime, duration } from '../lib/texts.ts';

const SHOWN = 150;

const rows = computed(() => radioLog.value.filter((e) => !heardOnly.value || e.heard).slice(0, SHOWN));

// Only the server has the sound of these
watch(() => state.status === 'on' && rows.value.some((e) => e.recording && !e.sound.length) && rows.value, (due) => {
    if (due) void findOutIfAvailable();
}, { immediate: true });

const channel = (e: LogEntry) => channelName(e.agency, e.channel) + agencySuffix(e.agency);

function what(e: LogEntry): string {
    if (e.note) return e.note;
    if (e.emergency) return e.emergency === 'raised' ? 'EMERGENCY' : 'Emergency cleared';
    return e.live ? 'talking…' : duration(e.end - e.start);
}
</script>
