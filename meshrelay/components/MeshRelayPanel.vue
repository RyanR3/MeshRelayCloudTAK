<template>
    <MenuPage name='MeshRelay'>
        <div
            v-if='!plugin.on'
            class='py-3 small'
        >
            MeshRelay is not running. If this stays, load it under Settings, Plugins.
        </div>
        <div
            v-else
            class='meshrelay py-2'
        >
            <button
                v-if='openEmergencies.length'
                type='button'
                class='mr-emergency-button mb-2'
                @click='showEmergencies'
            >
                <span class='mr-white-dot' /> {{ openEmergencies.length }} EMERGENCY
            </button>

            <div class='d-flex align-items-center gap-2 mb-2'>
                <div class='flex-grow-1 mr-cut'>
                    <strong>{{ state.me?.username ?? 'MeshRelay Command' }}</strong>
                    <div class='mr-hint mr-cut'>
                        {{ agencies }}
                    </div>
                </div>
                <span
                    class='mr-pill'
                    :class='onAir ? "off" : statusTexts[state.status].look'
                >{{ onAir ? 'ON AIR' : statusTexts[state.status].text }}</span>
                <button
                    v-if='state.status === "off" || state.status === "superseded"'
                    type='button'
                    class='btn btn-sm btn-primary'
                    :disabled='native'
                    @click='start'
                >
                    {{ state.status === 'off' ? 'Go on duty' : 'Take over here' }}
                </button>
                <button
                    v-if='state.status !== "off"'
                    type='button'
                    class='btn btn-sm btn-outline-secondary'
                    @click='stop'
                >
                    Go off duty
                </button>
            </div>

            <div
                v-if='error || (state.status !== "on" && state.reason)'
                class='small mb-2'
                :class='{ "text-red": error }'
                role='status'
            >
                {{ error || state.reason }}
            </div>
            <div
                v-if='state.me && isTooOld(state.me.version)'
                class='mr-notice mb-2'
                role='status'
            >
                This MeshRelay server ({{ state.me.version }}) is too old for CloudTAK. Parts of this will not work until it is updated to {{ OLDEST_TEXT }} or later.
            </div>
            <div
                v-if='state.notice'
                class='mr-notice mb-2'
                role='status'
            >
                {{ state.notice }}
            </div>

            <div
                v-if='state.status === "sign-in" || state.status === "lost" || waitingForSignIn'
                class='d-flex flex-wrap gap-2 mb-2'
            >
                <button
                    type='button'
                    class='btn btn-sm btn-primary'
                    @click='openSignIn(signInUrl)'
                >
                    Sign in to MeshRelay
                </button>
                <button
                    type='button'
                    class='btn btn-sm btn-outline-secondary'
                    @click='openSignIn(passwordSignInUrl)'
                >
                    With a password
                </button>
                <button
                    type='button'
                    class='btn btn-sm btn-outline-secondary'
                    @click='retryNow'
                >
                    Try now
                </button>
                <div
                    v-if='waitingForSignIn'
                    class='text-muted small w-100'
                >
                    Waiting for you to sign in in the other window.
                </div>
            </div>

            <template v-if='state.status === "off"'>
                <label
                    class='form-label small'
                    for='meshrelay-address'
                >MeshRelay address</label>
                <input
                    id='meshrelay-address'
                    v-model='address'
                    class='form-control form-control-sm mb-2'
                    type='url'
                    autocomplete='off'
                    spellcheck='false'
                    placeholder='https://meshrelay.example.org'
                >
                <div
                    v-if='maySetShared'
                    class='d-flex align-items-center gap-2 mb-2'
                >
                    <button
                        type='button'
                        class='mr-mini'
                        @click='share'
                    >
                        Use this address for everyone
                    </button>
                    <span
                        class='mr-hint'
                        role='status'
                    >{{ shared || (sharedAddress ? `Now: ${sharedAddress}` : 'Not set yet') }}</span>
                </div>
                <p
                    v-if='native'
                    class='mr-notice'
                >
                    MeshRelay is not supported in the CloudTAK app on this device. Open CloudTAK in Chrome or Edge on a computer.
                </p>
                <p class='text-muted small'>
                    On duty you hear your channels while you work on the map. The browser asks for the microphone; it is
                    only used while you hold the talk button. MeshRelay Command can stay open beside this.
                </p>
            </template>

            <div
                v-if='state.status === "on" || radioLog.length'
                class='d-flex gap-2 mb-2'
            >
                <button
                    v-if='state.status === "on"'
                    type='button'
                    class='mr-mini flex-fill'
                    @click='talkWindow.open()'
                >
                    Show talk window <span
                        v-if='unreadCount'
                        class='mr-count unread'
                    >{{ plural(unreadCount, 'new message') }}</span>
                </button>
                <button
                    type='button'
                    class='mr-mini flex-fill'
                    @click='logWindow.open()'
                >
                    Radio log
                </button>
            </div>

            <template v-if='state.status === "on"'>
                <div
                    class='mr-tabs'
                    role='tablist'
                >
                    <button
                        v-for='name in (["channels", "units"] as const)'
                        :key='name'
                        type='button'
                        role='tab'
                        class='mr-tab'
                        :class='{ active: tab === name }'
                        :aria-selected='tab === name'
                        @click='tab = name'
                    >
                        {{ name === 'channels' ? 'Channels' : 'Units' }}
                        <span
                            v-if='name === "units"'
                            class='mr-count'
                        >{{ state.units.length + state.takUnits.length }}</span>
                    </button>
                </div>
                <ChannelList v-if='tab === "channels"' />
                <UnitList v-else />
            </template>

            <DiagnosticsSection class='mt-3' />
        </div>
    </MenuPage>
</template>

<script setup lang='ts'>
import { computed, ref } from 'vue';
import MenuPage from './MenuPage.vue';
import ChannelList from './ChannelList.vue';
import UnitList from './UnitList.vue';
import DiagnosticsSection from './DiagnosticsSection.vue';
import { openEmergencies, showEmergencies } from '../lib/emergency-view.ts';
import { state, onAir, agencyName, goOnDuty, goOffDuty, retryNow } from '../lib/session.ts';
import { OLDEST_TEXT, address, isTooOld, maySetShared, sharedAddress, signInUrl, passwordSignInUrl } from '../lib/server.ts';
import { isNativeApp } from '../lib/cloudtak.ts';
import { signIn, stopWaiting, waitingForSignIn } from '../lib/signin.ts';
import { plural, statusTexts } from '../lib/texts.ts';
import { unreadCount } from '../lib/messages.ts';
import { radioLog } from '../lib/radio-log.ts';
import { logWindow, plugin, talkWindow } from '../lib/host.ts';

const error = ref('');
const shared = ref('');
const native = isNativeApp();
const tab = ref<'channels' | 'units'>('channels');

const agencies = computed(() => {
    if (!state.agencies.length) return '';
    return state.me?.agency ? agencyName(state.me.agency) : `All agencies (${state.agencies.length})`;
});

function start(): void {
    error.value = '';
    goOnDuty();
    // On a small screen the talk window covers everything, so leave it to the button
    if (state.status === 'connecting' && window.innerWidth >= 768) talkWindow.open();
}

async function share(): Promise<void> {
    error.value = '';
    shared.value = '';
    try {
        await plugin.shareAddress();
        shared.value = 'Saved for everyone';
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
}

function stop(): void {
    stopWaiting();
    goOffDuty();
    talkWindow.close();
}

async function openSignIn(url: () => string): Promise<void> {
    error.value = '';
    try {
        await signIn(url(), retryNow);
    } catch (err) {
        error.value = err instanceof Error ? err.message : String(err);
    }
}
</script>
