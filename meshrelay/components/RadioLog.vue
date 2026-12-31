<template>
    <div
        ref='content'
        class='meshrelay mr-log'
    >
        <div class='mr-tabs mr-log-tabs'>
            <button
                type='button'
                class='mr-tab'
                :class='{ active: recordings.tab === "live" }'
                @click='showTab("live")'
            >
                Radio Log
            </button>
            <button
                type='button'
                class='mr-tab'
                :class='{ active: recordings.tab === "recordings" }'
                @click='showTab("recordings")'
            >
                Recordings
            </button>
        </div>
        <div
            v-if='recordings.problem'
            class='mr-notice mr-log-problem'
            role='status'
        >
            {{ recordings.problem }}
        </div>
        <LiveLog v-if='recordings.tab === "live"' />
        <RecordingList v-else />
    </div>
</template>

<script setup lang='ts'>
import { onBeforeUnmount, useTemplateRef } from 'vue';
import LiveLog from './LiveLog.vue';
import RecordingList from './RecordingList.vue';
import { recordings, showTab } from '../lib/recordings.ts';
import { stopReplay } from '../lib/session.ts';
import { rememberBox } from '../lib/window-box.ts';

rememberBox(useTemplateRef<HTMLElement>('content'), 'log');

onBeforeUnmount(stopReplay); // nothing would be left to stop it with
</script>
