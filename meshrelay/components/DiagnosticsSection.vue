<template>
    <details>
        <summary class='small'>
            Diagnostics
        </summary>
        <div class='py-2'>
            <div
                v-if='error'
                class='alert alert-danger py-2 px-2 small mb-2'
                role='alert'
            >
                {{ error }}
            </div>

            <div class='d-flex flex-wrap gap-2 mb-2'>
                <button
                    class='btn btn-sm btn-primary'
                    :disabled='state.running || onDuty'
                    @click='run'
                >
                    {{ state.running ? 'Testing...' : 'Run test' }}
                </button>
                <button
                    class='btn btn-sm btn-outline-secondary'
                    :disabled='state.micRunning'
                    @click='testMicrophone'
                >
                    Test microphone
                </button>
                <button
                    class='btn btn-sm btn-outline-secondary'
                    @click='openSignIn'
                >
                    Sign in to MeshRelay
                </button>
                <button
                    class='btn btn-sm btn-outline-secondary'
                    :disabled='!state.rows.length || state.running'
                    @click='copy(resultsAsText())'
                >
                    {{ copied.startsWith('MeshRelay sign-in test') ? 'Copied' : 'Copy results' }}
                </button>
            </div>

            <p class='text-muted small mb-2'>
                {{ onDuty ? 'Go off duty to run the test.' : 'Checks the sign-in, the connection and the sound. Your console in another CloudTAK tab closes.' }}
            </p>

            <div
                v-for='row in state.rows'
                :key='row.name'
                class='card mb-1'
            >
                <div class='card-body p-2 small'>
                    <div class='d-flex align-items-center gap-2'>
                        <strong class='flex-grow-1'>{{ row.name }}</strong>
                        <span
                            class='badge'
                            :class='badge[row.result]'
                        >{{ row.result }}</span>
                    </div>
                    <div class='text-break user-select-text'>
                        {{ row.detail }}
                    </div>
                </div>
            </div>

            <div
                v-for='fix in state.fixes'
                :key='fix.title'
                class='mr-notice mt-2'
            >
                <strong>{{ fix.title }}</strong>
                <div>{{ fix.how }}</div>
                <div
                    v-for='line in fix.lines'
                    :key='line'
                    class='mr-setting'
                >
                    <code>{{ line }}</code>
                    <button
                        type='button'
                        class='mr-mini'
                        :aria-label='`Copy ${line}`'
                        @click='copy(line)'
                    >
                        {{ copied === line ? 'Copied' : 'Copy' }}
                    </button>
                </div>
                <div>{{ fix.after }}</div>
                <div
                    v-if='fix.warning'
                    class='mt-1'
                >
                    <strong>{{ fix.warning }}</strong>
                </div>
            </div>

            <div
                v-if='state.finishedAt'
                class='text-muted small mt-2'
            >
                Finished {{ state.finishedAt }}
            </div>
        </div>
    </details>
</template>

<script setup lang='ts'>
import { ref } from 'vue';
import { state, runChecks, testMicrophone, resultsAsText } from '../lib/checks.ts';
import { signInUrl } from '../lib/server.ts';
import { onDuty } from '../lib/session.ts';
import type { Result } from '../lib/checks.ts';

const error = ref('');
const copied = ref('');

const badge: Record<Result, string> = {
    'OK': 'bg-green-lt',
    'Failed': 'bg-red-lt',
    'Blocked': 'bg-red-lt',
    'Not signed in': 'bg-yellow-lt',
    'Skipped': 'bg-secondary-lt',
    'Info': 'bg-secondary-lt',
};

function message(err: unknown): string {
    return err instanceof Error ? err.message : String(err);
}

async function run(): Promise<void> {
    error.value = '';
    try {
        await runChecks();
    } catch (err) {
        error.value = message(err);
    }
}

function openSignIn(): void {
    error.value = '';
    try {
        window.open(signInUrl(), '_blank', 'noopener');
    } catch (err) {
        error.value = message(err);
    }
}

async function copy(text: string): Promise<void> {
    error.value = '';
    try {
        await navigator.clipboard.writeText(text);
        copied.value = text;
        setTimeout(() => { copied.value = ''; }, 2000);
    } catch (err) {
        error.value = `Could not copy: ${message(err)}`;
    }
}
</script>
