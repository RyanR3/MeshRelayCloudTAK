<template>
    <div
        ref='content'
        class='meshrelay mr-bodycam'
    >
        <video
            ref='video'
            class='mr-bodycam-video'
            autoplay
            playsinline
            muted
        />
        <div
            class='mr-bodycam-state'
            :class='viewer.kind'
            role='status'
        >
            {{ viewer.text }}
            <a
                v-if='viewer.onlyOnCommand'
                class='mr-mini d-inline-block mt-1'
                :href='`${address}${COMMAND_PATH}`'
                target='_blank'
                rel='noopener'
            >Open MeshRelay Command</a>
        </div>
        <div
            v-if='viewer.ducked'
            class='mr-bodycam-duck'
        >
            Sound paused while this unit is on the radio
        </div>
        <div
            v-if='viewer.how'
            class='mr-bodycam-info'
        >
            {{ viewer.how }}
            <div
                class='mr-bodycam-address mr-cut'
                :title='viewer.address'
            >
                {{ viewer.address }}
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { attach, detach, viewer } from '../lib/bodycam.ts';
import { scaleBodycam } from '../lib/scale.ts';
import { rememberBox } from '../lib/window-box.ts';
import { COMMAND_PATH } from '../lib/paths.ts';
import { address } from '../lib/server.ts';

const content = useTemplateRef<HTMLElement>('content');
scaleBodycam(content);
rememberBox(content, 'bodycam');

const video = useTemplateRef<HTMLVideoElement>('video');

onMounted(() => { if (video.value) attach(video.value); });
onBeforeUnmount(detach);
</script>
