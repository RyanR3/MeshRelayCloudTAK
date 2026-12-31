<template>
    <img
        :src='logoUrl'
        :width='size'
        :height='size'
        :style='ring'
        class='mr-logo flex-shrink-0 rounded-circle'
        alt=''
        draggable='false'
    >
</template>

<script setup lang='ts'>
// The MeshRelay logo where CloudTAK expects a Tabler icon. A colour is drawn
// as a ring around it; the logo keeps its own.
import { computed } from 'vue';
import logoUrl from '../lib/logo.png?inline';

const props = withDefaults(defineProps<{
    size?: number | string;
    color?: string;
    /** Passed to every icon; a picture has no lines to set */
    stroke?: number | string;
}>(), { size: 24, color: undefined, stroke: undefined });

// `currentColor` is an icon's ordinary colour, not a signal
const ring = computed(() => (props.color && props.color !== 'currentColor' ? { boxShadow: `0 0 0 4px ${props.color}` } : undefined));
</script>
