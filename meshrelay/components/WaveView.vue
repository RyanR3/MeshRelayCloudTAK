<template>
    <canvas
        ref='canvas'
        class='mr-wave'
        width='900'
        height='132'
        aria-hidden='true'
    />
</template>

<script setup lang='ts'>
// The sound coming in (blue) or the microphone while talking (red)
import { onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { wave } from '../lib/session.ts';

const canvas = useTemplateRef<HTMLCanvasElement>('canvas');
let frame = 0;
let flat = false;

function draw(): void {
    frame = requestAnimationFrame(draw);
    const ctx = canvas.value?.getContext('2d');
    const now = wave();
    if (!ctx || (!now && flat)) return;
    flat = !now;

    const { width, height } = ctx.canvas;
    const samples = new Uint8Array(now?.analyser.frequencyBinCount ?? 2).fill(128);
    now?.analyser.getByteTimeDomainData(samples);
    ctx.clearRect(0, 0, width, height);
    ctx.strokeStyle = now?.color ?? 'rgba(31,111,235,0.3)';
    ctx.lineWidth = now ? 6 : 4.5;
    ctx.beginPath();
    samples.forEach((sample, i) => ctx.lineTo(i * width / (samples.length - 1), sample / 128 * height / 2));
    ctx.stroke();
}

onMounted(draw);
onBeforeUnmount(() => cancelAnimationFrame(frame));
</script>
