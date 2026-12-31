<template>
    <button
        v-if='unit?.bodycam'
        type='button'
        class='mr-cam-button'
        :class='{ on: isWatched(person), dim: reconnecting }'
        title='Watch this unit&apos;s body cam'
        @click.stop='openBodycam(person)'
    >
        <BodycamIcon />Body cam{{ reconnecting ? ' (reconnecting)' : '' }}
    </button>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import BodycamIcon from './BodycamIcon.vue';
import { isWatched, openBodycam } from '../lib/bodycam.ts';
import type { Unit } from '../lib/protocol.ts';

const props = defineProps<{ unit?: Pick<Unit, 'agency_id' | 'username' | 'bodycam'> }>();

const person = computed(() => ({ agency: props.unit?.agency_id ?? '', user: props.unit?.username ?? '' }));
const reconnecting = computed(() => props.unit?.bodycam === 'reconnecting');
</script>
