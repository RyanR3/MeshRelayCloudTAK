<template>
    <div
        class='mr-unit'
        :class='{ talking: isTalking, target: isTarget }'
        :data-unit='u.username'
        @click='show'
    >
        <div
            class='mr-avatar'
            :style='{ background: agencyColor(u.agency_id) }'
        >
            {{ u.username.charAt(0).toUpperCase() }}
        </div>
        <div style='min-width: 0'>
            <div class='mr-cut'>
                <button
                    type='button'
                    class='mr-plain mr-unit-name'
                    title='Show on the map'
                >
                    {{ u.username }}
                </button>
                <span
                    v-if='u.status?.name'
                    class='mr-status ms-1'
                ><i :style='{ background: statusColor(u.status.code) }' />{{ u.status.name }}</span>
            </div>
            <div class='mr-unit-meta mr-cut'>
                {{ meta }}
            </div>
        </div>
        <div class='mr-unit-right'>
            <template v-if='u.location'>
                <span
                    v-if='u.location.battery !== undefined'
                    :class='{ "mr-low": u.location.battery <= 20 }'
                >{{ u.location.battery }}% · </span>{{ ago(u.location.at) }}
            </template>
            <template v-else>
                no position
            </template>
            <div class='mr-unit-actions'>
                <button
                    v-if='u.direct'
                    type='button'
                    class='mr-mini'
                    :class='{ on: isTarget }'
                    :title='isTarget ? "You are talking to this unit only. Click to talk on the channel again." : "Your talk goes to this unit only, not its channel"'
                    @click.stop='talk'
                >
                    {{ isTarget ? 'Talking to unit' : 'Talk to unit' }}
                </button>
                <button
                    type='button'
                    class='mr-mini'
                    @click.stop='writeTo(toUnit(u.agency_id, u.username))'
                >
                    Message
                </button>
                <BodycamButton
                    :unit='u'
                    class='mr-mini'
                />
            </div>
        </div>
    </div>
</template>

<script setup lang='ts'>
import { computed } from 'vue';
import BodycamButton from './BodycamButton.vue';
import { state, agencyName, backToChannel, channelName, talkDirect } from '../lib/session.ts';
import { map, talkWindow } from '../lib/host.ts';
import { toUnit } from '../lib/messages.ts';
import { writeTo } from '../lib/unit-view.ts';
import { unitKey } from '../lib/units-map.ts';
import { agencyColor, ago, assignedText, statusColor } from '../lib/texts.ts';
import type { Unit } from '../lib/protocol.ts';

const props = defineProps<{ unit: Unit }>();
/** Clicked, but it has no position; with the words to show */
const emit = defineEmits<{ nowhere: [text: string] }>();

const u = computed(() => props.unit);
const isTalking = computed(() => state.talks.some((t) => t.agency === u.value.agency_id && t.user === u.value.username));
const isTarget = computed(() => state.direct?.agency === u.value.agency_id && state.direct.user === u.value.username);

const meta = computed(() => [
    channelName(u.value.agency_id, u.value.channel),
    state.me?.agency ? '' : agencyName(u.value.agency_id),
    u.value.account !== u.value.username ? u.value.account : '',
    assignedText(u.value),
].filter(Boolean).join(' · '));

function show(): void {
    const at = u.value.location;
    if (at) map.show(at.lat, at.lon, { key: unitKey(u.value) });
    else emit('nowhere', `${u.value.username} has not shared a position.`);
}

function talk(): void {
    if (isTarget.value) return backToChannel();
    talkDirect({ agency: u.value.agency_id, user: u.value.username });
    talkWindow.open();
}
</script>
