<template>
    <section class='mr-messages'>
        <div class='mr-title border-top'>
            <span>Messages <span
                v-if='unreadCount'
                class='mr-count unread'
            >{{ unreadCount }}</span></span>
        </div>
        <div
            v-if='!messages.list.length'
            class='mr-empty'
        >
            No messages yet
        </div>
        <div
            v-else
            ref='box'
            class='mr-message-list'
        >
            <div
                v-for='m in shown'
                :key='m.id'
                class='mr-message'
                :class='[m.dir, { unread: isUnread(m) }]'
            >
                <div class='mr-message-meta'>
                    <template v-if='m.dir === "in"'>
                        <button
                            type='button'
                            class='mr-plain'
                            title='Write back'
                            @click='writeTo(sender(m))'
                        >
                            {{ m.from }}
                        </button>
                        <template v-if='m.tak_uid'>
                            {{ ' ' }}<span class='mr-tak-tag'>TAK</span>{{ m.tak_source === 'master' ? ' (master)' : '' }}
                        </template>
                        → Dispatch
                    </template>
                    <template v-else>
                        {{ m.from }} → <b>{{ m.to }}</b>{{ delivery(m) }}
                    </template>
                    · {{ clockTime(m.at) }}
                </div>
                {{ m.text }}
            </div>
        </div>
        <div ref='end' />

        <form
            v-if='state.status === "on"'
            class='mr-compose'
            @submit.prevent='send'
        >
            <select
                v-model='value'
                class='form-select form-select-sm'
                aria-label='Send to'
            >
                <option
                    v-for='r in recipients'
                    :key='r.value'
                    :value='r.value'
                >
                    {{ r.label }}
                </option>
            </select>
            <div class='d-flex gap-2'>
                <input
                    ref='field'
                    v-model='draft.text'
                    class='form-control form-control-sm'
                    type='text'
                    maxlength='2000'
                    autocomplete='off'
                    placeholder='Message…'
                    aria-label='Message'
                >
                <button
                    type='submit'
                    class='mr-mini mr-send'
                >
                    Send
                </button>
            </div>
        </form>
    </section>
</template>

<script setup lang='ts'>
import { computed, nextTick, onBeforeUnmount, onMounted, useTemplateRef, watch } from 'vue';
import { state, notify, readMessages, sendText, talkTarget, unitLabel } from '../lib/session.ts';
import { draft, isUnread, messages, toTakUser, toUnit, unreadCount } from '../lib/messages.ts';
import type { Message, Recipient } from '../lib/messages.ts';
import { writeTo } from '../lib/unit-view.ts';
import { clockTime } from '../lib/texts.ts';

const SHOWN = 80;
const MAX_BYTES = 2000;

const box = useTemplateRef<HTMLElement>('box');
const end = useTemplateRef<HTMLElement>('end');
const field = useTemplateRef<HTMLInputElement>('field');

const shown = computed(() => messages.list.slice(-SHOWN));

const sender = (m: Message) => (m.tak_uid ? toTakUser(m.agency, m.tak_uid, m.from, m.tak_source) : toUnit(m.agency, m.from));

function delivery(m: Message): string {
    const why = m.not_sent ? ` (${m.not_sent})` : '';
    if (!m.sent && !m.queued) return m.tak_uid || why ? ` · not delivered${why}` : ' · nobody reached';
    return (m.queued ? ` · ${m.queued} offline (will deliver)` : '') + (m.not_queued ? ` · ${m.not_queued} offline not delivered${why}` : '');
}

// --- Writing ---------------------------------------------------------------------

const online = computed((): Recipient[] => {
    const channel = talkTarget.value;
    return [
        ...(channel && !channel.allcall ? [{ value: 'channel', label: `Everyone on ${channel.name}`, address: { to_channel: state.talkKey } }] : []),
        ...state.agencies.map((a) => ({ value: `all|${a.id}`, label: `All units · ${a.name}`, address: { to_agency: a.id } })),
        ...state.units.map((u) => toUnit(u.agency_id, u.username, unitLabel(u.agency_id, u.username))).toSorted((a, b) => a.label.localeCompare(b.label)),
        ...state.takUnits.map((t) => toTakUser(t.agency, t.uid, t.callsign, t.source)).toSorted((a, b) => a.label.localeCompare(b.label)),
    ];
});

/** Someone chosen stays chosen when they go offline: the words are for them, not for whoever is next in the list */
const recipients = computed((): Recipient[] => {
    const { to } = draft;
    if (!to || online.value.some((r) => r.value === to.value)) return online.value;
    if ('unit' in to.address) return [...online.value, { ...to, label: `${to.label} (offline)` }];
    return 'tak' in to.address ? [...online.value, { ...to }] : online.value;
});

const recipient = computed(() => recipients.value.find((r) => r.value === draft.to?.value) ?? recipients.value[0]);
const value = computed({
    get: () => recipient.value?.value,
    set: (wanted) => { draft.to = online.value.find((r) => r.value === wanted) ?? draft.to; },
});

function send(): void {
    const text = draft.text.trim();
    if (!text || !recipient.value) return;
    if (new TextEncoder().encode(text).length > MAX_BYTES) return notify('That message is too long.');
    if (sendText(text, recipient.value.address)) draft.text = '';
    else notify('Not sent: disconnected.');
}

async function focusField(): Promise<void> {
    await nextTick();
    field.value?.scrollIntoView({ block: 'nearest' });
    field.value?.focus();
}
watch(() => draft.picked, focusField);

// --- Reading ---------------------------------------------------------------------
// The unit is told that its message was read, so only when it can be seen

let visible = false;
const read = () => { if (visible) readMessages(); };
const observer = new IntersectionObserver((seen) => {
    visible = seen.at(-1)?.isIntersecting ?? false;
    read();
});

watch(() => messages.list.at(-1)?.id, () => {
    if (box.value) box.value.scrollTop = box.value.scrollHeight;
    read();
}, { flush: 'post' });

onMounted(() => {
    if (box.value) box.value.scrollTop = box.value.scrollHeight;
    if (end.value) observer.observe(end.value);
    window.addEventListener('focus', read);
    document.addEventListener('visibilitychange', read);
    if (draft.picked) void focusField();
    draft.picked = 0;
});

onBeforeUnmount(() => {
    observer.disconnect();
    window.removeEventListener('focus', read);
    document.removeEventListener('visibilitychange', read);
});
</script>
