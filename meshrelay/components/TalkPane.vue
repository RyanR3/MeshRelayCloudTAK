<template>
    <div
        ref='content'
        class='meshrelay mr-talk'
    >
        <section
            class='mr-tx'
            :class='{ direct: state.direct }'
        >
            <div class='mr-title'>
                Transmit
                <span
                    class='mr-pill'
                    :class='status.look'
                >{{ status.text }}</span>
            </div>
            <div class='mr-tx-head'>
                <div class='mr-tx-name mr-cut'>
                    {{ state.direct ? `Direct: ${unitLabel(state.direct.agency, state.direct.user)}` : talkTarget?.name ?? '—' }}
                </div>
                <div class='mr-tx-meta'>
                    {{ meta }}
                </div>
                <button
                    v-if='state.direct'
                    type='button'
                    class='mr-back'
                    @click='backToChannel'
                >
                    Back to {{ talkTarget?.name ?? 'channel' }}
                </button>
            </div>

            <button
                type='button'
                class='mr-ptt'
                :class='look'
                :aria-disabled='look === "blocked"'
                :data-tx='state.tx'
                @pointerdown='onPointerDown'
                @pointerup='release'
                @pointerleave='release'
                @pointercancel='release'
                @contextmenu.prevent
            >
                <svg
                    viewBox='0 0 24 24'
                    fill='none'
                    stroke='currentColor'
                    stroke-width='1.6'
                >
                    <path d='M12 2a3 3 0 0 1 3 3v7a3 3 0 0 1-6 0V5a3 3 0 0 1 3-3z' />
                    <path d='M19 10v2a7 7 0 0 1-14 0v-2' />
                    <line
                        x1='12'
                        y1='19'
                        x2='12'
                        y2='22'
                    />
                </svg>
                <span>{{ state.direct ? 'HOLD TO TALK TO UNIT' : 'HOLD TO TALK' }}</span>
            </button>
            <div class='mr-ptt-hint'>
                or hold <kbd>Space</kbd>
            </div>

            <div class='mr-rows'>
                <div
                    v-if='transmitting'
                    class='mr-row'
                    role='status'
                >
                    <span class='mr-dot red pulse' /><span>{{ transmitting }}</span>
                </div>
                <div
                    v-else
                    class='mr-row'
                >
                    <span
                        class='mr-dot'
                        :class='talkBlocked ? "yellow" : "green"'
                    /><span>{{ talkBlocked || 'Ready' }}</span>
                    <button
                        v-if='state.status === "off" || state.status === "superseded"'
                        type='button'
                        class='mr-mini'
                        @click='goOnDuty'
                    >
                        {{ state.status === 'off' ? 'Go on duty' : 'Take over here' }}
                    </button>
                </div>
                <div
                    v-if='state.status !== "on" && state.reason'
                    class='mr-hint'
                >
                    {{ state.reason }}
                </div>
                <div
                    v-if='state.receiving'
                    class='mr-row'
                >
                    <span class='mr-dot blue pulse' /><span>Receiving — {{ state.receiving }}</span>
                </div>
                <div
                    v-if='state.replyTo'
                    class='mr-row'
                >
                    <span class='mr-dot blue' /><span>Direct from <b>{{ unitLabel(state.replyTo.agency, state.replyTo.user) }}</b></span>
                    <button
                        v-if='!isTarget(state.replyTo)'
                        type='button'
                        class='mr-mini'
                        @click='talkDirect(state.replyTo)'
                    >
                        Reply
                    </button>
                </div>
                <div
                    v-if='marked && !isTarget(marked)'
                    class='mr-row'
                >
                    <span class='mr-dot blue' /><span>On the map: <b>{{ unitLabel(marked.agency, marked.user) }}</b></span>
                    <button
                        type='button'
                        class='mr-mini'
                        @click='talkDirect(marked)'
                    >
                        Talk to unit
                    </button>
                </div>
                <div
                    v-if='state.notice'
                    class='mr-notice'
                    role='status'
                >
                    {{ state.notice }}
                </div>
                <div
                    v-if='state.status === "on" && state.microphone === "blocked"'
                    class='mr-row'
                >
                    <span class='mr-dot yellow' /><span>{{ state.microphoneError }}</span>
                    <button
                        type='button'
                        class='mr-mini'
                        @click='openMicrophone'
                    >
                        Retry
                    </button>
                </div>
                <div
                    v-if='state.status === "on" && !state.soundRunning'
                    class='mr-row'
                >
                    <span class='mr-dot yellow' /><span>The browser holds the sound back.</span>
                    <button
                        type='button'
                        class='mr-mini'
                        @click='resumeSound'
                    >
                        Enable radio audio
                    </button>
                </div>
            </div>

            <WaveView />
            <label class='mr-volume'>
                Volume
                <input
                    type='range'
                    min='0'
                    max='2'
                    step='0.05'
                    :value='state.volume'
                    @input='setVolume(Number(($event.target as HTMLInputElement).value))'
                    @change='($event.target as HTMLInputElement).blur()'
                >
                <output>{{ Math.round(state.volume * 100) }}%</output>
            </label>
        </section>

        <EmergencyList />

        <MessageList />

        <section>
            <div class='mr-title border-top'>
                Now Talking
            </div>
            <button
                v-for='t in talking'
                :key='`${t.agency}|${t.channel}|${t.user}`'
                type='button'
                class='mr-plain mr-talking'
                title='Show on the map'
                @click='showUnit(t.agency, t.user)'
            >
                <span class='mr-dot red pulse' />
                <span style='min-width: 0'>
                    <strong class='d-block mr-cut'>{{ t.user }}</strong>
                    <span class='mr-hint d-block mr-cut'>{{ where(t) }}</span>
                </span>
                <span
                    v-if='t.heard'
                    class='heard'
                >heard</span>
            </button>
            <div
                v-if='!talking.length'
                class='mr-empty'
            >
                Quiet
            </div>
        </section>
    </div>
</template>

<script setup lang='ts'>
import { computed, onBeforeUnmount, onMounted, useTemplateRef } from 'vue';
import { useRoute } from 'vue-router';
import EmergencyList from './EmergencyList.vue';
import MessageList from './MessageList.vue';
import WaveView from './WaveView.vue';
import {
    state, talkBlocked, talkTarget, agencyName, channelName, unitLabel, unitOfMarker,
    key, release, unkey, talkDirect, backToChannel, goOnDuty, openMicrophone, resumeSound, setVolume,
} from '../lib/session.ts';
import type { Person, Talk } from '../lib/session.ts';
import { showUnit } from '../lib/unit-view.ts';
import { scaleTalkWindow } from '../lib/scale.ts';
import { rememberBox } from '../lib/window-box.ts';
import { duration, plural, statusTexts } from '../lib/texts.ts';
import { canTalk } from '../lib/protocol.ts';

const route = useRoute();
let bySpace = false;

const content = useTemplateRef<HTMLElement>('content');
scaleTalkWindow(content);
rememberBox(content, 'talk');

const status = computed(() => statusTexts[state.status]);

/** The unit whose marker is open in CloudTAK's menu, matched by TAK UID, never by name */
const marked = computed(() => {
    const unit = String(route.name).startsWith('home-menu-cot') ? unitOfMarker(String(route.params.uid ?? '')) : undefined;
    return unit?.direct ? { agency: unit.agency_id, user: unit.username } : undefined;
});

const meta = computed(() => {
    if (state.direct) return 'Only this unit hears you. Not recorded.';
    const target = talkTarget.value;
    if (!target) return 'Pick a channel';
    if (target.allcall) {
        const groups = state.channels.filter((c) => c.agency === target.agency && c.kind === 'talkgroup');
        const units = groups.reduce((sum, c) => sum + (c.units ?? 0), 0);
        return `${agencyName(target.agency)} · ${plural(groups.length, 'talkgroup')} · ${plural(units, 'unit')}`;
    }
    const row = target.row;
    return [
        agencyName(target.agency),
        plural(row?.units ?? 0, 'unit'),
        row && !canTalk(row) ? 'Listen only' : '',
        row?.kind === 'lmr' && canTalk(row) ? 'Radio: your talk goes out over it' : '',
        row?.kind === 'zello' && canTalk(row) ? 'Zello: your talk goes out over it' : '',
    ].filter(Boolean).join(' · ');
});

const look = computed(() => {
    if (state.tx === 'asking' || state.tx === 'talking') return 'active';
    if (state.tx !== 'idle' || state.txStopped) return 'busy';
    return talkBlocked.value ? 'blocked' : '';
});

const transmitting = computed(() => {
    const time = `${Math.floor(state.txSeconds / 60)}:${String(state.txSeconds % 60).padStart(2, '0')}`;
    switch (state.tx) {
        case 'asking': return state.txTo ? `Talking to ${state.txTo}…` : 'Transmitting…';
        case 'talking': return `${state.txTo ? `Talking to ${state.txTo} only` : 'Transmitting'} · ${time}`;
        case 'waiting': return `Queued #${state.txQueue}${state.txHolder ? ` — ${state.txHolder} is talking` : ''}`;
        case 'recording': return `Queued #${state.txQueue} — recording, plays when the channel is free · ${time}`;
    }
    return state.txStopped;
});

const talking = computed(() => state.talks.toSorted((a, b) => a.start - b.start));

const where = (t: Talk) => [
    channelName(t.agency, t.channel),
    state.me?.agency ? '' : agencyName(t.agency),
    duration(state.clock - t.start),
].filter(Boolean).join(' · ');

const isTarget = (p: Person) => state.direct?.agency === p.agency && state.direct.user === p.user;

function onPointerDown(e: PointerEvent): void {
    if (e.button === 0 && e.isPrimary) key();
}

// Hold Space to talk anywhere on the page, as on the Command page, while this
// window shows what goes out. Not where Space types or works one of
// CloudTAK's own controls.
const TYPING = 'input, textarea, select, [contenteditable]:not([contenteditable="false"])';
const CONTROLS = 'button, a, summary, [role="button"], [role="menuitem"], [role="tab"], [role="option"], [role="checkbox"], [role="switch"]';

function spaceTalks(target: EventTarget | null): boolean {
    if (!(target instanceof Element)) return true;
    return !target.closest(TYPING) && (!!target.closest('.meshrelay') || !target.closest(CONTROLS));
}

function onKeyDown(e: KeyboardEvent): void {
    if (e.code !== 'Space') {
        // With one of these down some systems never report Space coming up
        if (bySpace && ['Meta', 'Control', 'Alt'].includes(e.key)) stopSpace();
        return;
    }
    if (!bySpace && (state.status !== 'on' || e.ctrlKey || e.altKey || e.metaKey || !spaceTalks(e.target))) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.repeat || bySpace) return;
    bySpace = true;
    key();
}

function onKeyUp(e: KeyboardEvent): void {
    if (e.code !== 'Space' || !bySpace) return;
    e.preventDefault();
    e.stopPropagation();
    stopSpace();
}

function stopSpace(): void {
    bySpace = false;
    void release();
}

const onBlur = () => { bySpace = false; };

onMounted(() => {
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('blur', onBlur);
});

onBeforeUnmount(() => {
    window.removeEventListener('keydown', onKeyDown, true);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', onBlur);
    void unkey();
});
</script>
