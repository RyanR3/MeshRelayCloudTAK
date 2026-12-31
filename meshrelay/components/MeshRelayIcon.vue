<template>
    <img
        :src='logoUrl'
        :width='size'
        :height='size'
        :style='ring'
        class='flex-shrink-0 rounded-circle'
        alt=''
        draggable='false'
    >
</template>

<script setup lang='ts'>
// The MeshRelay logo where CloudTAK expects a Tabler icon. A colour is drawn
// as a ring around it; the logo keeps its own.
import { computed } from 'vue';
// no-inline: a file of its own that the browser can cache
import logoUrl from '../lib/logo.png?url&no-inline';

const props = withDefaults(defineProps<{
    size?: number | string;
    color?: string;
    /** Passed to every icon; a picture has no lines to set */
    stroke?: number | string;
}>(), { size: 24, color: undefined, stroke: undefined });

// `currentColor` is an icon's ordinary colour, not a signal
const ring = computed(() => (props.color && props.color !== 'currentColor' ? { boxShadow: `0 0 0 4px ${props.color}` } : undefined));
</script>

<style scoped>
/* The logo is dark and muted; lifted so it reads at 20 pixels on a dark panel */
img {
    filter: brightness(1.6) saturate(1.25);
}
</style>
