import { reactive } from 'vue';
import { WHOAMI_PATH, WS_PATH } from './paths.ts';
import { OLDEST_TEXT, address, isTooOld, serverOrigin } from './server.ts';

export type Result = 'OK' | 'Failed' | 'Blocked' | 'Not signed in' | 'Skipped' | 'Info';
export type Row = { name: string; result: Result; detail: string };

export type Fix = {
    title: string;
    how: string;
    /** To copy as they are */
    lines: string[];
    after: string;
    warning?: string;
};

const TIMEOUT_MS = 8000;
const MIC_ROW = 'Microphone test';
/** The microphone test runs on its own button; keep it beside its permission row */
const MIC_PERMISSION_ROW = 'Microphone permission';

/** Kept outside the component so results survive leaving and reopening the panel */
export const state = reactive({
    rows: [] as Row[],
    running: false,
    micRunning: false,
    finishedAt: '',
    /** What to set, and where, for what the test found */
    fixes: [] as Fix[],
});

function describe(err: unknown): string {
    return err instanceof Error || err instanceof DOMException
        ? `${err.name}: ${err.message}`
        : String(err);
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Rejects when a browser call never answers, so one check cannot stall the rest */
async function within<T>(work: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
        return await Promise.race([work, new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error(`no answer in ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS);
        })]);
    } finally {
        clearTimeout(timer);
    }
}

function setRow(name: string, result: Result, detail: string): void {
    const row = state.rows.find((r) => r.name === name);
    if (row) Object.assign(row, { result, detail });
    else state.rows.push({ name, result, detail });

    const mic = state.rows.findIndex((r) => r.name === MIC_ROW);
    if (mic < 0) return;
    const [micRow] = state.rows.splice(mic, 1);
    const permission = state.rows.findIndex((r) => r.name === MIC_PERMISSION_ROW);
    state.rows.splice(permission < 0 ? state.rows.length : permission + 1, 0, micRow);
}

/** Records what the browser refused under CloudTAK's Content-Security-Policy */
class PolicyWatch {
    seen: { directive: string; uri: string }[] = [];

    private listener = (e: SecurityPolicyViolationEvent) => {
        if (e.disposition !== 'enforce') return;
        this.seen.push({ directive: e.effectiveDirective, uri: e.blockedURI || '(no address)' });
    };

    start(): void {
        document.addEventListener('securitypolicyviolation', this.listener);
    }

    stop(): void {
        document.removeEventListener('securitypolicyviolation', this.listener);
    }

    /** Run a check and say which refusals happened while it ran */
    async during<T>(run: () => Promise<T>, about: (uri: string) => boolean): Promise<{ value: T; blocked: string }> {
        const from = this.seen.length;
        const value = await run();
        await sleep(50); // the event is delivered just after the failure itself
        const blocked = this.seen.slice(from)
            .filter((v) => about(v.uri))
            .map((v) => `${v.directive} refused ${v.uri}`)
            .join('; ');
        return { value, blocked };
    }
}

/** With this page's and the server's real addresses, to paste */
const allowOnMeshRelay = (): Fix => ({
    title: 'Allow this CloudTAK on the MeshRelay server',
    how: 'If you are signed in to MeshRelay already, this is missing. In its config.json, or in its environment, which is used instead when it is set. Keep addresses that are there already.',
    lines: [`"console_origins": ["${window.location.origin}"]`, `MESHRELAY_CONSOLE_ORIGINS=${window.location.origin}`],
    after: 'Then restart MeshRelay.',
    warning: 'Only for an address you control: CloudTAK, and every plugin in it, can then act as the MeshRelay dispatcher who is signed in to that browser, including talking on the radio.',
});

const allowInCloudTAK = (origin: string): Fix => ({
    title: 'Allow the connection in CloudTAK\'s security policy',
    how: 'In the environment of the api service. If the setting is there already, add the address to it after a comma.',
    lines: [`NGINX_CSP_CONNECT_SRC=${origin.replace(/^https:/, 'wss:')}`],
    after: 'Then recreate the api container (docker compose up -d api). It does not have to be built again.',
});

/** Whether CloudTAK's own policy stops the connection, which needs no sign-in to find out */
async function policyStopsSocket(origin: string, watch: PolicyWatch): Promise<string> {
    const { blocked } = await watch.during(async () => {
        try {
            const probe = new WebSocket(origin.replace(/^https:/, 'wss:') + WS_PATH);
            await sleep(100);
            probe.close();
        } catch {
            // the refusal is reported as an event
        }
    }, (uri) => uri.startsWith('wss:'));
    return blocked;
}

type Identity = { result: Result; detail: string; consoleAllowed: boolean; skip: string; hidden?: boolean };

async function checkIdentity(origin: string): Promise<Identity> {
    const started = performance.now();
    const took = () => `${Math.round(performance.now() - started)} ms`;
    const no = (result: Result, detail: string, skip: string): Identity => ({ result, detail, consoleAllowed: false, skip });

    let status = '';
    try {
        // No headers here: they would cause a preflight, which carries no cookies
        // and is refused by the sign-on proxy
        const res = await fetch(origin + WHOAMI_PATH, {
            credentials: 'include',
            mode: 'cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });

        const type = res.headers.get('content-type') || 'no content type';
        status = `HTTP ${res.status}, ${type}, ${took()}`
            + (res.redirected ? `, redirected to ${new URL(res.url).origin}${new URL(res.url).pathname}` : '');
        const text = await res.text();

        let body: Record<string, unknown> | undefined;
        try {
            const parsed: unknown = JSON.parse(text);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed as Record<string, unknown>;
        } catch {
            // not JSON, reported below
        }

        if (res.status === 401) {
            const detail = `${status}${body ? '' : ', answer is not JSON'}${body?.error ? `, ${String(body.error)}` : ''}`;
            return no('Not signed in', detail, 'not signed in to MeshRelay');
        }
        if (res.status === 200 && body) {
            const facts = body;
            const show = (key: string) => facts[key] === undefined ? '(missing)' : String(facts[key]);
            const detail = [
                status,
                `username: ${show('username')}`,
                `agency: ${facts.agency === '' ? '(none, super admin)' : show('agency')}`,
                `role: ${show('role')}`,
                `console_allowed: ${show('console_allowed')}`,
                ...(isTooOld(String(facts.version ?? '')) ? [`too old for CloudTAK, update to ${OLDEST_TEXT} or later`] : []),
                ...(facts.why ? [`why: ${show('why')}`] : []),
                `version: ${show('version')}`,
            ].join(', ');
            // A 200 that names nobody is not proof of a session
            if (facts.signed_in !== true || !facts.username) return no('Failed', detail, 'the identity answer names no signed-in user');
            return {
                result: 'OK',
                detail,
                consoleAllowed: facts.console_allowed === true,
                skip: `this account may not open the console${facts.why ? ` (${show('why')})` : ''}`,
            };
        }
        return no('Failed', `${status}, unexpected answer: ${text.slice(0, 200).replace(/\s+/g, ' ') || '(empty)'}`,
            'the identity check failed');
    } catch (err) {
        if (status) return no('Failed', `${status}, then the answer broke off: ${describe(err)}`, 'the identity check failed');
        if (err instanceof TypeError) {
            return { ...no('Failed', 'blocked before an answer: CORS, CSP or the sign-on redirect. Either this page\'s address '
                + `(${window.location.origin}) is not listed on the MeshRelay server, or there is no sign-on cookie for `
                + 'MeshRelay yet; the browser cannot tell which. Press Sign in to MeshRelay, then run the test again. '
                + `If it still fails, check the server's list, that it can be reached, and that it is ${OLDEST_TEXT} or later. ${describe(err)}, ${took()}`,
            'the identity check failed'), hidden: true };
        }
        return no('Failed', `no answer: ${describe(err)}, ${took()}`, 'the identity check failed');
    }
}

/** Says what a console message is without repeating any name from it */
function describeMessage(data: string | ArrayBuffer): { ok: boolean; text: string } {
    if (typeof data !== 'string') return { ok: false, text: `binary, ${data.byteLength} bytes` };
    let body: { type?: unknown; reason?: unknown; data?: Record<string, unknown> | null } | null;
    try {
        body = JSON.parse(data);
    } catch {
        return { ok: false, text: `text, not JSON, ${data.length} characters` };
    }
    if (body?.type === 'closed') return { ok: false, text: `type closed, reason ${String(body.reason ?? '(none)')}` };
    if (body?.type !== 'update') return { ok: false, text: `unexpected type ${String(body?.type ?? '(none)').slice(0, 40)}, ${data.length} characters` };

    const lists = body.data ?? {};
    const counts = ['clients', 'agencies', 'channels', 'tak_units'].map((key) => {
        const list = lists[key];
        if (Array.isArray(list)) return `${key} ${list.length}`;
        if (list && typeof list === 'object') return `${key} ${Object.keys(list).length}`;
        return `${key} ${list === null ? '0 (null)' : '(missing)'}`;
    });
    return { ok: true, text: `type update, ${counts.join(', ')}` };
}

function checkSocket(origin: string): Promise<[Result, string]> {
    const url = origin.replace(/^https:/, 'wss:') + WS_PATH;

    return new Promise((resolve) => {
        const started = performance.now();
        const took = () => `${Math.round(performance.now() - started)} ms`;
        const facts: string[] = [];
        let opened = false;
        let outcome: Result | undefined;
        let done = false;
        let closing: ReturnType<typeof setTimeout> | undefined;

        let ws: WebSocket;
        try {
            ws = new WebSocket(url);
        } catch (err) {
            resolve(['Failed', `${url}: ${describe(err)}`]);
            return;
        }
        ws.binaryType = 'arraybuffer';

        const finish = (result: Result) => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            clearTimeout(closing);
            ws.close();
            resolve([result, `${url}: ${facts.join(', ')}`]);
        };

        const timer = setTimeout(() => {
            facts.push(opened ? `no message within ${TIMEOUT_MS / 1000} s` : `did not open within ${TIMEOUT_MS / 1000} s`);
            finish('Failed');
        }, TIMEOUT_MS);

        ws.onopen = () => {
            opened = true;
            facts.push(`open after ${took()}`);
        };
        ws.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
            if (outcome) return;
            const message = describeMessage(e.data);
            outcome = message.ok ? 'OK' : 'Failed';
            clearTimeout(timer);
            facts.push(`first message: ${message.text}`);
            // Give the close handshake a moment so its code can be reported
            clearTimeout(closing);
            closing = setTimeout(() => finish(outcome ?? 'Failed'), 1500);
            ws.close(1000);
        };
        ws.onerror = () => {
            facts.push('error event (browsers give no reason)');
            // A socket refused by CSP may never send its close event
            closing ??= setTimeout(() => finish(outcome ?? 'Failed'), 1000);
        };
        ws.onclose = (e) => {
            facts.push(`closed after ${took()}, code ${e.code}, reason ${e.reason || '(none)'}`);
            if (!opened) facts.push('the server refused the connection, or it was blocked on the way');
            finish(outcome ?? 'Failed');
        };
    });
}

/** What the page's Permissions-Policy says, where the browser exposes it */
function microphonePolicy(): string {
    const doc = document as Document & { featurePolicy?: { allowsFeature(name: string): boolean } };
    if (!doc.featurePolicy) return 'page policy: not reported by this browser';
    return `page policy: ${doc.featurePolicy.allowsFeature('microphone') ? 'allowed' : 'not allowed'}`;
}

async function checkMicrophonePermission(): Promise<[Result, string]> {
    const policy = microphonePolicy();
    if (!navigator.mediaDevices?.getUserMedia) return ['Failed', `no microphone support on this page, ${policy}`];
    if (policy.endsWith('not allowed')) return ['Blocked', policy];
    try {
        const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
        const detail = `permission: ${status.state}, ${policy}`;
        if (status.state === 'denied') return ['Blocked', detail];
        return status.state === 'granted'
            ? ['OK', detail]
            : ['Info', `${detail}. Press Test microphone to be asked`];
    } catch (err) {
        return ['Info', `permission state not available (${describe(err)}), ${policy}`];
    }
}

export async function testMicrophone(): Promise<void> {
    if (state.micRunning) return;
    state.micRunning = true;
    try {
        if (!navigator.mediaDevices?.getUserMedia) {
            setRow(MIC_ROW, 'Failed', `getUserMedia is not available, secure page: ${window.isSecureContext}`);
            return;
        }
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        try {
            const track = stream.getAudioTracks()[0];
            const rate = track?.getSettings().sampleRate;
            setRow(MIC_ROW, 'OK', `${track?.label || '(no label)'}, sample rate ${rate ?? 'not reported'}. Microphone released`);
        } finally {
            for (const track of stream.getTracks()) track.stop();
        }
    } catch (err) {
        const refused = err instanceof DOMException && ['NotAllowedError', 'SecurityError'].includes(err.name);
        setRow(MIC_ROW, refused ? 'Blocked' : 'Failed', `${describe(err)}, ${microphonePolicy()}`);
    } finally {
        state.micRunning = false;
    }
}

async function checkCodec(kind: 'AudioEncoder' | 'AudioDecoder'): Promise<[Result, string]> {
    if (!(kind in window)) return ['Failed', `${kind} is not in this browser`];
    const config = { codec: 'opus', sampleRate: 16000, numberOfChannels: 1 };
    try {
        const { supported } = kind === 'AudioEncoder'
            ? await within(AudioEncoder.isConfigSupported({ ...config, bitrate: 16000 }))
            : await within(AudioDecoder.isConfigSupported(config));
        return [supported ? 'OK' : 'Failed', `${kind}, Opus 16 kHz mono supported: ${supported ? 'yes' : 'no'}`];
    } catch (err) {
        return ['Failed', `${kind}: ${describe(err)}`];
    }
}

async function checkWorklet(ctx: AudioContext, url: string, processor: string): Promise<[Result, string]> {
    const shown = url.startsWith('blob:') ? 'blob: address' : new URL(url, window.location.href).pathname;
    if (!ctx.audioWorklet) return ['Failed', 'AudioWorklet is not available on this page'];
    try {
        await within(ctx.audioWorklet.addModule(url));
        new AudioWorkletNode(ctx, processor).disconnect();
        return ['OK', `loaded from ${shown}`];
    } catch (err) {
        return ['Failed', `${shown}: ${describe(err)}`];
    }
}

async function checkAudio(watch: PolicyWatch): Promise<void> {
    if (!('AudioContext' in window)) {
        setRow('Audio output', 'Failed', 'AudioContext is not in this browser');
    } else {
        let ctx: AudioContext | undefined;
        try {
            ctx = new AudioContext();
            setRow('Audio output', 'OK', `AudioContext yes, sample rate ${ctx.sampleRate}, state ${ctx.state}, `
                + `AudioWorklet ${ctx.audioWorklet ? 'yes' : 'no'}`);
        } catch (err) {
            setRow('Audio output', 'Failed', describe(err));
        }

        if (ctx) {
            const audio = ctx;
            const source = `registerProcessor('meshrelay-probe-blob', class extends AudioWorkletProcessor { process() { return false; } });`;
            const blobUrl = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));

            const viaBlob = await watch.during(
                () => checkWorklet(audio, blobUrl, 'meshrelay-probe-blob'),
                (uri) => uri.startsWith('blob')
            );
            URL.revokeObjectURL(blobUrl);
            report('Audio worklet from a blob', viaBlob);

            void audio.close().catch(() => undefined);
        }
    }

    setRow('Opus encoder', ...await checkCodec('AudioEncoder'));
    setRow('Opus decoder', ...await checkCodec('AudioDecoder'));
}

function report(name: string, { value: [result, detail], blocked }: { value: [Result, string]; blocked: string }): void {
    if (blocked && result !== 'OK') setRow(name, 'Blocked', `CSP: ${blocked}. ${detail}`);
    else setRow(name, result, detail);
}

/** Runs every check in order. Throws only when the address cannot be used */
export async function runChecks(): Promise<void> {
    if (state.running) return;
    const origin = serverOrigin();
    const host = new URL(origin).host;

    state.running = true;
    state.finishedAt = '';
    state.fixes = [];
    state.rows = state.rows.filter((row) => row.name === MIC_ROW);

    const watch = new PolicyWatch();
    watch.start();
    try {
        const aboutServer = (uri: string) => uri.includes(host);
        const who = await watch.during(() => checkIdentity(origin), aboutServer);
        report('Identity', { value: [who.value.result, who.value.detail], blocked: who.blocked });
        if (who.value.hidden) state.fixes.push(allowOnMeshRelay());
        if (who.value.consoleAllowed) {
            const socket = await watch.during(() => checkSocket(origin), aboutServer);
            report('Console socket', socket);
            if (socket.blocked) state.fixes.push(allowInCloudTAK(origin));
        } else {
            const blocked = await policyStopsSocket(origin, watch);
            setRow('Console socket', blocked ? 'Blocked' : 'Skipped', blocked ? `CSP: ${blocked}` : `not opened: ${who.value.skip}`);
            if (blocked) state.fixes.push(allowInCloudTAK(origin));
        }
        setRow(MIC_PERMISSION_ROW, ...await checkMicrophonePermission());
        await checkAudio(watch);

        const refused = [...new Set(watch.seen.map((v) => `${v.directive} refused ${v.uri}`))];
        setRow('Page security policy (CSP)', refused.length ? 'Blocked' : 'OK',
            refused.join('; ') || 'nothing was refused during the test');
        setRow('Page', 'Info', `origin ${window.location.origin}, secure context ${window.isSecureContext}, `
            + `cross-origin isolated ${window.crossOriginIsolated}, ${navigator.userAgent}`);
        state.finishedAt = new Date().toLocaleString();
    } finally {
        watch.stop();
        state.running = false;
    }
}

export function resultsAsText(): string {
    return [
        'MeshRelay sign-in test',
        `Address: ${address.value}`,
        `Finished: ${state.finishedAt || 'not finished'}`,
        ...state.rows.map((row) => `${row.name}: ${row.result}. ${row.detail}`),
    ].join('\n');
}
