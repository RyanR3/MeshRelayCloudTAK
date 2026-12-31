<template>
    <div
        v-if='recordings.tab === "live"'
        class='meshrelay d-flex align-items-center gap-2'
    >
        <select
            v-model='heardOnly'
            class='form-select form-select-sm w-auto'
            aria-label='What to show'
        >
            <option :value='false'>
                All channels
            </option>
            <option :value='true'>
                Monitored only
            </option>
        </select>
        <button
            type='button'
            class='mr-mini'
            title='Download the log as CSV'
            @click='exportLog'
        >
            Export
        </button>
        <button
            type='button'
            class='mr-mini'
            @click='clearLog'
        >
            Clear
        </button>
    </div>
</template>

<script setup lang='ts'>
import { clearLog, heardOnly, logAsCsv } from '../lib/radio-log.ts';
import { recordings } from '../lib/recordings.ts';
import { agencyName, channelName } from '../lib/session.ts';
import { download } from '../lib/zip.ts';

function exportLog(): void {
    const csv = logAsCsv({ agency: agencyName, channel: channelName });
    download(new Blob([csv], { type: 'text/csv' }), `radio-log-${new Date().toISOString().slice(0, 10)}.csv`);
}
</script>
