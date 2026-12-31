<template>
    <div
        v-if='!inUse'
        class='mr-empty'
    >
        {{ state.status === 'sign-in' ? 'Sign in to MeshRelay to see the recordings.' : 'Go on duty to see the recordings.' }}
    </div>
    <div
        v-else-if='available === false'
        class='mr-empty'
    >
        Recordings are not available on this server.
    </div>
    <template v-else>
        <form
            class='mr-log-filters'
            @submit.prevent='searchRecordings'
        >
            <input
                v-model='filters.date'
                type='date'
                class='form-control form-control-sm'
                aria-label='Day'
                @change='searchRecordings'
            >
            <select
                v-model='filters.channel'
                class='form-select form-select-sm'
                aria-label='Channel'
                @change='searchRecordings'
            >
                <option value=''>
                    All channels
                </option>
                <option
                    v-for='c in state.channels'
                    :key='`${c.agency}|${c.channel}`'
                    :value='`${c.agency}|${c.channel}`'
                >
                    {{ c.name }}{{ agencySuffix(c.agency) }}
                </option>
            </select>
            <input
                v-model='filters.unit'
                class='form-control form-control-sm'
                placeholder='Unit'
                aria-label='Unit'
                autocomplete='off'
            >
            <input
                v-model='filters.words'
                class='form-control form-control-sm'
                placeholder='Words'
                aria-label='Words'
                title='Find recordings whose transcript contains these words'
                autocomplete='off'
            >
            <button
                type='submit'
                class='mr-mini'
            >
                Search
            </button>
            <button
                type='button'
                class='mr-mini'
                :disabled='!recordings.selected.size || !!recordings.preparing'
                title='Download the selected recordings as WAV files with transcripts.csv, in one zip'
                @click='downloadSelected'
            >
                {{ recordings.preparing || (recordings.selected.size ? `Download (${recordings.selected.size})` : 'Download') }}
            </button>
        </form>
        <div
            v-if='recordings.rows.length >= MAX_ROWS'
            class='mr-hint mr-log-more'
        >
            Only the newest {{ MAX_ROWS }} are shown. Narrow it by channel, unit or words to see older ones.
        </div>
        <div class='mr-log-table'>
            <table v-if='recordings.rows.length'>
                <thead>
                    <tr>
                        <th class='pick'>
                            <input
                                type='checkbox'
                                title='Select all'
                                aria-label='Select all'
                                :checked='recordings.selected.size === recordings.rows.length'
                                :indeterminate='recordings.selected.size > 0 && recordings.selected.size < recordings.rows.length'
                                @change='selectAll(($event.target as HTMLInputElement).checked)'
                            >
                        </th>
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
                        v-for='r in recordings.rows'
                        :key='r.id'
                    >
                        <tr
                            :data-recording='r.id'
                            :class='{ more: r.text }'
                        >
                            <td class='pick'>
                                <input
                                    type='checkbox'
                                    title='Select for download'
                                    aria-label='Select for download'
                                    :checked='recordings.selected.has(r.id)'
                                    @change='select(r.id, ($event.target as HTMLInputElement).checked)'
                                >
                            </td>
                            <td>{{ clockTime(r.start) }}</td>
                            <td
                                class='channel'
                                :title='recordingChannel(r)'
                            >
                                {{ recordingChannel(r) }}<span
                                    v-if='r.shared'
                                    class='mr-kind'
                                >shared</span>
                            </td>
                            <td :title='recordingUser(r)'>
                                <b>{{ recordingUser(r) }}</b>
                            </td>
                            <td>{{ duration(r.duration_ms) }}</td>
                            <td>
                                <ReplayButton
                                    :play-key='recordingKey(r.id)'
                                    label='Play'
                                    @click='playRecording(r.id)'
                                />
                            </td>
                        </tr>
                        <tr
                            v-if='r.text'
                            class='transcript'
                        >
                            <td colspan='2' />
                            <td
                                colspan='4'
                                title='Machine transcript: may contain mistakes'
                            >
                                {{ r.text }}
                            </td>
                        </tr>
                    </template>
                </tbody>
            </table>
            <div
                v-else
                class='mr-empty'
            >
                {{ recordings.searching ? 'Searching…' : recordings.empty }}
            </div>
        </div>
    </template>
</template>

<script setup lang='ts'>
import { onMounted, watch } from 'vue';
import ReplayButton from './ReplayButton.vue';
import { state, agencySuffix } from '../lib/session.ts';
import {
    MAX_ROWS, available, downloadSelected, filters, inUse, playRecording, recordingChannel, recordingKey, recordings, recordingUser,
    searchRecordings, select, selectAll,
} from '../lib/recordings.ts';
import { clockTime, duration } from '../lib/texts.ts';

onMounted(() => { if (state.status === 'on') void searchRecordings(); });

// Later, or for another account
watch(() => state.status === 'on' && !recordings.asked, (due) => { if (due) void searchRecordings(); });
</script>
