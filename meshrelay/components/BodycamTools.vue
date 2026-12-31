<template>
    <div class='meshrelay d-flex align-items-center gap-2'>
        <button
            v-if='viewer.hasSound'
            type='button'
            class='mr-mini'
            @click='toggleSound'
        >
            {{ viewer.soundOn ? 'Mute' : 'Unmute' }}
        </button>
        <button
            v-if='viewer.unit && !viewer.onlyOnCommand'
            type='button'
            class='mr-mini'
            title='Play this stream in a window of its own'
            @click='popOut'
        >
            Pop out
        </button>
    </div>
</template>

<script setup lang='ts'>
import { popOut, toggleSound, viewer } from '../lib/bodycam.ts';
</script>
