<template>
    <button
        type='button'
        class='mr-mini'
        :class='{ on: playing }'
    >
        {{ playing ? '■ Stop' : `▶ ${label}` }}
    </button>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import { state } from '../lib/session.ts';

const props = defineProps<{ playKey: string; label: string }>();

const playing = computed(() => state.replaying === props.playKey);
</script>
