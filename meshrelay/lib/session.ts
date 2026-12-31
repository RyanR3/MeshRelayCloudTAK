// The console itself: socket, sound, microphone and what is known about the
// channels. It lives outside the components, so the panel and the talk window
// can come and go. Views read `state` and call the functions below.
//
// A stuck transmitter is the worst that can happen here. So: only key() starts
// a transmission and only a press calls it, every fault ends it, and nothing
// (a reconnect, a grant, a new channel) ever starts one again by itself.
import { computed, reactive, readonly } from 'vue';
import { AudioEngine, audioSupported } from './audio.ts';
import { WS_PATH } from './paths.ts';
import { isNativeApp } from './cloudtak.ts';
import { plugin } from './host.ts';
import { OLDEST_TEXT, address, consoleQuery, load, save, serverOrigin, whoAmI } from './server.ts';
import type { Me } from './server.ts';
import {
    allCallKey, canTalk, channelKey, isBridge, microphoneFrame, parseFrame,
    DENY_NO_PERMISSION, DENY_QUEUE_FULL, EMERGENCY_CHANNEL, TX_LIMIT_BY,
} from './protocol.ts';
import { decodeOpus } from './opus.ts';
import type { Packet } from './opus.ts';
import { forgetRecordings, recordingTranscript } from './recordings.ts';
import { addMessage, forgetMessages, markRead, readAll, replaceMessages } from './messages.ts';
import type { Address } from './messages.ts';
import {
    ALL_CALL, clearLog, keepSound, logEmergency, logRecording, logStatus, logTalk, logTranscript, talkEnded, talkGoesOn,
} from './radio-log.ts';
import type { LogEntry } from './radio-log.ts';
import { alarmDue, emergencyKey, isOpen, mergeEmergency } from './emergencies.ts';
import type { Emergency } from './emergencies.ts';
import type { Agency, Channel, EmergencyMessage, Frame, ServerMessage, TakUnit, Unit } from './protocol.ts';

const MAX_KEY_MS = 60000; // the server's own limit on radio channels, here on every channel
const PAUSE_AFTER_LIMIT_MS = 2000;
const GRANT_TIMEOUT_MS = 2000;
const ANSWER_TIMEOUT_MS = 1500;
const DIRECT_TIMEOUT_MS = 3000;
const MIC_SILENT_MS = 1000; // no samples at all, not quiet speech
const ASLEEP_MS = 3000; // samples or timers this far apart: the computer slept
const MAX_UNSENT_BYTES = 6000; // about 1.5 s of audio stuck in the browser
const MAX_HELD_PACKETS = 15; // speech kept while the grant is on its way
const SERVER_SILENT_MS = 10000; // an update comes every 2 s
const OPEN_TIMEOUT_MS = 10000;
const TALK_GAP_MS = 1500;
const RECEIVING_MS = 900;
const REPLY_MS = 30000;
const NOTICE_MS = 8000;
const REFUSAL_MS = 2500;
const STOPPED_MS = 6000;
const MAX_LISTEN = 64;
const EMERGENCIES_TOLD_MS = 3000; // after connecting: those still on have been sent again by then
const RETRY_MS = [3000, 5000, 10000, 20000, 30000];

const TALK_KEY = 'meshrelay-talk-channel';
const LISTEN_KEY = 'meshrelay-listen-channels';
const VOLUME_KEY = 'meshrelay-volume';

export type Status = 'off' | 'connecting' | 'sign-in' | 'on' | 'lost' | 'superseded';
/** `asking`: keyed, no answer yet. `waiting`: in line, not heard. `recording`: played when the channel is free */
export type Tx = 'idle' | 'asking' | 'waiting' | 'talking' | 'recording';
export type Talk = Person & { channel: number; start: number; heard: boolean };
export type Person = { agency: string; user: string };
type RadioListener = (from: Person) => void;

const store = reactive({
    status: 'off' as Status,
    /** Why the status is what it is */
    reason: '',
    notice: '',
    me: undefined as Me | undefined,
    agencies: [] as Agency[],
    channels: [] as Channel[],
    units: [] as Unit[],
    takUnits: [] as TakUnit[],
    /** The channel shown as selected: heard, and talked on */
    talkKey: '',
    /** The channel the server was last told */
    tunedKey: '',
    /** The server has not said yes to that channel yet */
    tuning: false,
    listen: loadListen(),
    direct: undefined as (Person & { ready: boolean }) | undefined,
    tx: 'idle' as Tx,
    /** The unit the current press talks to, empty for the channel */
    txTo: '',
    txQueue: 0,
    txHolder: '',
    txSeconds: 0,
    /** Why the last press ended, for a moment */
    txStopped: '',
    talks: [] as Talk[],
    /** Whose voice is coming in */
    receiving: '',
    /** What is played again, or about to be */
    replaying: '',
    /** Goes on while on duty, for durations */
    clock: 0,
    replyTo: undefined as Person | undefined,
    /** Also acknowledged ones, and ended ones until dismissed */
    emergencies: [] as Emergency[],
    microphone: 'off' as 'off' | 'asking' | 'ready' | 'blocked',
    microphoneError: '',
    soundRunning: false,
    volume: loadVolume(),
});

export const state = readonly(store);

export const onDuty = computed(() => store.status !== 'off');
export type Target = { agency: string; channel: number; allcall: boolean; name: string; row?: Channel };

/** The selected channel, when the server lists it */
export const talkTarget = computed(() => targetOf(store.talkKey));

function targetOf(key: string): Target | undefined {
    const all = store.agencies.find((a) => allCallKey(a.id) === key);
    if (all) return { agency: all.id, channel: 0, allcall: true, name: 'All Call' };
    const row = store.channels.find((c) => channelKey(c) === key);
    return row && { agency: row.agency, channel: row.channel, allcall: false, name: row.name, row };
}

/** The microphone may be going out right now */
export const onAir = computed(() => ['asking', 'talking', 'recording'].includes(store.tx));

/** Why PTT would do nothing, or empty */
export const talkBlocked = computed(() => {
    if (store.status !== 'on') return 'Disconnected';
    if (store.direct) {
        if (!store.direct.ready) return `Calling ${store.direct.user}…`;
    } else if (!talkTarget.value) {
        return 'Pick a channel';
    } else if (talkTarget.value.row && !canTalk(talkTarget.value.row)) {
        return 'Listen only: this console may not talk here';
    } else if (store.tuning || store.tunedKey !== store.talkKey) {
        return 'Changing channel…';
    }
    if (store.microphone === 'asking') return 'Allow the microphone in the browser';
    if (store.microphone !== 'ready') return 'No microphone';
    if (!store.soundRunning) return 'Radio audio is off';
    return '';
});

type Press = {
    startedAt: number;
    granted: boolean;
    lastSampleAt: number;
    /** By the wall clock, which goes on while the computer sleeps */
    checkedAt: number;
    held: Uint8Array[];
    sent: number;
    /** The button is up; the last packets are on their way */
    ending: boolean;
};

let engine: AudioEngine | undefined;
let radioListener: RadioListener | undefined;
let socket: WebSocket | undefined;
let press: Press | undefined;
/** Goes up whenever a pending answer stops mattering */
let attempt = 0;
let failures = 0;
let retryTimer: ReturnType<typeof setTimeout> | undefined;
let ticker: ReturnType<typeof setInterval> | undefined;
let lastMessageAt = 0;
let openedAt = 0;
let pauseUntil = 0;
let directAskedAt = 0;
let replyUntil = 0;
let noticeUntil = 0;
let monitorSent = '';
let monitorAskedAt = 0;
let monitorAnswersDue = 0;
let monitorAgainAt = 0;
let channelAskedAt = 0;
let channelAgainAt = 0;
/** What has to be known about this connection's server; older ones never answer `channel` */
let answers: 'unknown' | 'yes' | 'no' = 'unknown';
/** This connection got its first tuning */
let tunedOnce = false;

/** Emergencies this connection told of, and when all of them must have come */
const emergenciesTold = new Set<string>();
let emergenciesToldBy = 0;
let alarmAt = -Infinity;

let closedReason = '';
const talkSeen = new Map<string, { at: number; entry: LogEntry }>();
/** Whose log this is */
let logOf = '';
/** Goes up when a replay on its way is not wanted any more */
let replays = 0;
let receivingUntil = 0;
let stoppedUntil = 0;
/** Nothing was ever selected here, so the first channel may be */
let mayPick = false;

const now = () => performance.now();

function loadListen(): string[] {
    try {
        const saved: unknown = JSON.parse(load(LISTEN_KEY) || '[]');
        return Array.isArray(saved) ? saved.filter((key) => typeof key === 'string') : [];
    } catch {
        return [];
    }
}

function loadVolume(): number {
    const saved = Number.parseFloat(load(VOLUME_KEY));
    return saved >= 0 && saved <= 2 ? saved : 1;
}

export function notify(text: string): void {
    store.notice = text;
    noticeUntil = now() + NOTICE_MS;
}

/** Told of every piece of a unit's radio voice that is played here */
export function onRadioFrom(listener: RadioListener | undefined): void {
    radioListener = listener;
}

function play(id: string, from: Person, opus: Uint8Array<ArrayBuffer>): void {
    engine?.play(id, opus);
    if (engine?.running && store.volume > 0) radioListener?.(from);
}

export const agencyName = (id: string) => store.agencies.find((a) => a.id === id)?.name ?? id;

/** The agency after a channel's name, where a super admin sees several */
export const agencySuffix = (id: string) => (id && !store.me?.agency && store.agencies.length > 1 ? ` · ${agencyName(id)}` : '');

export function channelName(agency: string, channel: number): string {
    const listed = store.channels.find((c) => c.agency === agency && c.channel === channel);
    if (listed) return listed.name;
    if (channel === ALL_CALL) return 'All Call';
    if (channel < 0) return 'TAK';
    return channel < 50 ? `Channel ${channel + 1}` : `Channel ${channel}`;
}

export const talkersOn = (c: { agency: string; channel: number }) => store.talks
    .filter((t) => t.agency === c.agency && t.channel === c.channel)
    .map((t) => t.user);

/** With the agency, where a super admin sees several */
export const unitLabel = (agency: string, user: string) => (
    agency && !store.me?.agency && store.agencies.length > 1 ? `${user} (${agencyName(agency)})` : user
);

/** What to draw as a wave now, in which colour */
export function wave(): { analyser: AnalyserNode; color: string } | undefined {
    if (press && engine?.spoken) return { analyser: engine.spoken, color: '#EF4444' };
    if (store.receiving && engine) return { analyser: engine.heard, color: '#3B82F6' };
    return undefined;
}

/** A phone or plugin whose TAK marker is the one with this UID */
export const unitOfMarker = (uid: string) => (uid ? store.units.find((u) => u.tak?.uid === uid || u.map_uid === uid) : undefined);

// --- On and off duty ---------------------------------------------------------

/** Call from a click: it is what lets the browser play sound */
export function goOnDuty(): void {
    if (store.status !== 'off' && store.status !== 'superseded') return;
    if (!plugin.on) return; // a page that is still open after the plugin was unloaded
    if (isNativeApp()) {
        store.reason = 'MeshRelay is not supported in the CloudTAK app on this device. Open CloudTAK in Chrome or Edge on a computer.';
        return;
    }
    let origin: string;
    try {
        origin = serverOrigin();
    } catch (err) {
        store.reason = err instanceof Error ? err.message : String(err);
        return;
    }
    if (!audioSupported()) {
        store.reason = 'This browser cannot play MeshRelay audio. Use a current Chrome or Edge.';
        return;
    }

    const mine = new AudioEngine({
        state: () => {
            if (engine !== mine) return;
            store.soundRunning = mine.running;
            if (press && !mine.running) void unkey('Sound was stopped by the browser.');
        },
        microphoneLost: () => {
            if (engine !== mine) return;
            void unkey('The microphone was disconnected.');
            store.microphone = 'blocked';
            store.microphoneError = 'The microphone was disconnected.';
        },
    });
    engine = mine;
    mine.volume = store.volume;
    mine.load().catch(() => {
        if (engine === mine) goOffDuty('The browser could not start the sound.');
    });

    ticker = setInterval(tick, 250);
    window.addEventListener('pointerdown', resumeSound, true); // a click anywhere lets a held-back sound start
    window.addEventListener('blur', onLeave);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('offline', onOffline);
    document.addEventListener('freeze', onLeave);
    document.addEventListener('visibilitychange', onVisibility);

    failures = 0;
    void openMicrophone();
    void connect(origin);
}

export function goOffDuty(reason = ''): void {
    shutDown();
    store.status = 'off';
    store.reason = reason;
    store.notice = '';
    store.txStopped = '';
    store.me = undefined;
    store.direct = undefined;
    store.replyTo = undefined;
    forgetMessages(); // the server has them
}

/** The log outlasts going off duty; this ends it, too */
export function forgetAll(): void {
    goOffDuty();
    clearLog();
}

/** Everything but the words on the screen */
function shutDown(): void {
    drop();
    store.emergencies = [];
    alarmAt = -Infinity;
    window.removeEventListener('pointerdown', resumeSound, true);
    clearInterval(ticker);
    window.removeEventListener('blur', onLeave);
    window.removeEventListener('pagehide', onLeave);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('freeze', onLeave);
    document.removeEventListener('visibilitychange', onVisibility);
    stopReplay();
    forgetRecordings();
    engine?.close();
    engine = undefined;
    store.soundRunning = false;
    store.microphone = 'off';
    store.microphoneError = '';
}

const onLeave = () => { void unkey(); };
const onOffline = () => { void unkey('The network was lost while you were talking.'); };
const onVisibility = () => { if (document.hidden) onLeave(); };

export async function openMicrophone(): Promise<void> {
    const mine = engine;
    if (!mine || store.microphone === 'asking') return;
    store.microphone = 'asking';
    store.microphoneError = '';
    try {
        await mine.openMicrophone();
        if (engine === mine) store.microphone = 'ready';
    } catch (err) {
        if (engine !== mine) return;
        const refused = err instanceof DOMException && err.name === 'NotAllowedError';
        store.microphone = 'blocked';
        store.microphoneError = refused
            ? 'The microphone is blocked for this page. Allow it in the browser, then try again. Listening works.'
            : 'No microphone could be opened. Listening works.';
    }
}

export function resumeSound(): void {
    if (!store.soundRunning) engine?.resume();
}

export function setVolume(value: number): void {
    store.volume = Math.min(2, Math.max(0, value));
    save(VOLUME_KEY, String(store.volume));
    if (engine) engine.volume = store.volume;
}

// --- Connection ----------------------------------------------------------------

/** Ends the connection and forgets what it told us. Leaves sound and microphone open */
function drop(): void {
    void unkey();
    attempt++;
    clearTimeout(retryTimer);
    const old = socket;
    socket = undefined;
    if (old) {
        old.onopen = old.onmessage = old.onclose = null;
        old.close();
    }
    if (store.direct) store.direct.ready = false; // asked again on the next connection
    store.agencies = [];
    store.channels = [];
    store.units = [];
    store.takUnits = [];
    store.talks = [];
    emergenciesTold.clear();
    emergenciesToldBy = 0;
    store.receiving = '';
    store.tunedKey = '';
    store.tuning = false;
    for (const { entry } of talkSeen.values()) talkEnded(entry);
    talkSeen.clear();
    monitorSent = '';
    monitorAnswersDue = 0;
    monitorAgainAt = 0;
    channelAgainAt = 0;
    answers = 'unknown';
    tunedOnce = false;
    closedReason = '';
}

async function connect(origin: string): Promise<void> {
    drop();
    const mine = attempt;
    store.status = 'connecting';
    store.reason = '';

    const who = await whoAmI(origin);
    if (mine !== attempt) return;

    if (who.kind === 'not-allowed') return goOffDuty(`MeshRelay does not let you use the console: ${who.why}`);
    if (who.kind === 'signed-out' || (who.kind === 'unreadable' && !store.me)) {
        stopReplay();
        forgetRecordings();
        store.status = 'sign-in';
        store.reason = who.kind === 'signed-out'
            ? 'Sign in to MeshRelay to go on duty.'
            : 'Sign in to MeshRelay to go on duty. If you are signed in already, the address may be wrong, this page is not on the server\'s list, or the server is older than ' + OLDEST_TEXT + '. Diagnostics below shows what to set.';
        return;
    }
    if (who.kind !== 'ok') return retryLater(who.kind === 'error' ? who.why : 'MeshRelay cannot be reached, or you were signed out.');

    // Another account's choices are not this one's
    if (store.me && store.me.username !== who.me.username) store.direct = undefined;
    if (store.me && (store.me.username !== who.me.username || store.me.agency !== who.me.agency)) store.emergencies = [];
    store.me = who.me;
    const account = `${who.me.username}|${who.me.agency}`;
    if (logOf && logOf !== account) {
        stopReplay();
        clearLog();
        forgetMessages();
        forgetRecordings();
    }
    logOf = account;
    store.talkKey = load(TALK_KEY);
    if (who.me.agency && !store.talkKey.startsWith(`${who.me.agency}:`)) store.talkKey = '';
    mayPick = !store.talkKey;

    const url = new URL(origin.replace(/^https:/, 'wss:') + WS_PATH);
    url.search = consoleQuery({}, who.me).toString();

    try {
        socket = new WebSocket(url);
    } catch {
        return retryLater('The browser refused the connection.');
    }
    socket.binaryType = 'arraybuffer';
    openedAt = lastMessageAt = now();
    socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
        lastMessageAt = now();
        if (typeof data !== 'string') {
            const frame = parseFrame(data);
            if (frame) onFrame(frame);
            return;
        }
        let message: ServerMessage;
        try {
            message = JSON.parse(data) as ServerMessage;
        } catch {
            return;
        }
        onMessage(message);
    };
    socket.onclose = () => lost(closedReason);
}

function lost(closed: string): void {
    const wasOpen = store.status === 'on';
    if (press) void unkey('Connection lost while you were talking.');
    if (closed === 'superseded') {
        drop();
        shutDown();
        store.status = 'superseded';
        store.reason = 'Your console was opened in another CloudTAK tab or window. It stays there until you take it over.';
        return;
    }
    if (wasOpen) failures = 0;
    if (closed === 'switched') store.direct = undefined;
    retryLater(wasOpen ? 'Connection lost.' : 'MeshRelay did not open the connection.');
}

function retryLater(reason: string): void {
    drop();
    store.status = 'lost';
    store.reason = reason;
    retryTimer = setTimeout(retryNow, RETRY_MS[Math.min(failures++, RETRY_MS.length - 1)]);
}

export function retryNow(): void {
    if (store.status !== 'lost' && store.status !== 'sign-in') return;
    void connect(address.value);
}

function send(message: Record<string, unknown>): void {
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function tick(): void {
    const t = now();
    store.clock = t;
    engine?.tidy();
    soundAlarm();
    if (press) watchPress(press, t);

    if (store.notice && t > noticeUntil) store.notice = '';
    if (store.replyTo && t > replyUntil) store.replyTo = undefined;
    if (store.receiving && t > receivingUntil) store.receiving = '';
    if (store.txStopped && t > stoppedUntil) store.txStopped = '';
    if (store.talks.length) {
        store.talks = store.talks.filter((talk) => {
            const seen = talkSeen.get(talkId(talk));
            if (seen && t - seen.at <= TALK_GAP_MS) return true;
            if (seen) talkEnded(seen.entry);
            talkSeen.delete(talkId(talk));
            return false;
        });
    }

    if (!socket) return;
    if (emergenciesToldBy && t > emergenciesToldBy) {
        // Over while we were away: the server sends each one that is on when we connect
        emergenciesToldBy = 0;
        for (const e of store.emergencies) if (!emergenciesTold.has(emergencyKey(e))) e.active = false;
    }
    if (store.direct && !store.direct.ready && tunedOnce && t - directAskedAt > DIRECT_TIMEOUT_MS) {
        endDirect(`Cannot talk to ${store.direct.user}: no answer.`);
        send({ type: 'direct', user: '' });
    }
    watchTuning(t);
    const opening = socket.readyState === WebSocket.CONNECTING;
    if (opening ? t - openedAt > OPEN_TIMEOUT_MS : t - lastMessageAt > SERVER_SILENT_MS) lost('');
}

// --- What the server says ------------------------------------------------------

function onMessage(message: ServerMessage): void {
    switch (message.type) {
        case 'closed':
            closedReason = message.reason ?? '';
            void unkey();
            break;
        case 'update':
            onUpdate(message.data ?? {});
            break;
        case 'talk':
            noteTalk(message.agency, message.channel, message.user);
            break;
        case 'emergency':
            onEmergency(message);
            break;
        case 'channel':
            onChannelAnswer(message);
            break;
        case 'monitor':
            onMonitorAnswer(message.keys ?? []);
            break;
        case 'direct':
            if (!isDirect(message)) break; // the end of one, or an answer to an older choice
            if (!message.ok) endDirect(`Cannot talk to ${message.user}: ${message.why || 'refused'}.`);
            else if (store.direct) store.direct.ready = true;
            break;
        case 'direct_end':
            if (isDirect(message)) endDirect(`${message.user} ${message.why === 'offline' ? 'went offline' : `cannot be reached: ${message.why ?? ''}`}.`);
            break;
        case 'direct_unplayable':
            notify(`Direct talk from ${message.user} could not be played: ${message.why ?? ''}.`);
            break;
        case 'refused':
            onRefused(message.command ?? '', message.reason ?? 'MeshRelay did not do that; try again.', message.text ?? '');
            break;
        case 'status':
            onStatus(message);
            break;
        case 'messages':
            replaceMessages(message.list ?? []);
            break;
        case 'message':
            addMessage(message);
            if (message.dir === 'in' && engine?.running) engine.chime();
            break;
        case 'message_read':
            markRead(message.id);
            break;
        case 'recording':
            logRecording(message);
            break;
        case 'transcript':
            logTranscript(message.id, message.text ?? '');
            recordingTranscript(message.id, message.text ?? '');
            break;
    }
}

function onUpdate(data: { clients?: Unit[] | null; agencies?: Agency[] | null; channels?: Channel[] | null; tak_units?: TakUnit[] | null }): void {
    store.agencies = data.agencies ?? [];
    // A row without an agency would address every agency at once
    store.channels = (data.channels ?? []).filter((c) => c.agency && c.kind !== 'shared');
    store.units = (data.clients ?? []).filter((u) => !u.console);
    store.takUnits = data.tak_units ?? [];
    if (store.status !== 'on') emergenciesToldBy = now() + EMERGENCIES_TOLD_MS;
    store.status = 'on';
    store.reason = '';

    if (store.talkKey && !talkTarget.value) {
        if (!store.direct) void unkey();
        store.talkKey = '';
        mayPick = false; // words meant for that channel must not go to the first one
        notify('Your channel is no longer available. Pick another one.');
    }
    if (!store.talkKey && mayPick) {
        // As the Command page does, but never a radio or Zello by itself
        const first = store.channels.find((c) => canTalk(c) && !isBridge(c));
        if (first) store.talkKey = channelKey(first);
    }
    if (press && !store.direct && talkBlocked.value) void unkey(talkBlocked.value);
    if (!tunedOnce || (store.talkKey && store.talkKey !== store.tunedKey)) tune();
    else sendMonitor(); // a chosen channel may have come into the list

    const direct = store.direct;
    if (direct) {
        const unit = store.units.find((u) => u.agency_id === direct.agency && u.username === direct.user);
        if (!unit?.direct) {
            endDirect(`${direct.user} went offline.`);
            send({ type: 'direct', user: '' });
        }
    }
}

function onRefused(command: string, reason: string, text: string): void {
    notify(command === 'message' && text ? `${reason} (message: "${text}")` : reason);
    if (command === 'channel') {
        // The server is still on the old channel, so nothing here may key
        void unkey();
        store.tuning = true;
        channelAgainAt = now() + 1000;
    } else if (command === 'direct') {
        if (store.direct) endDirect(reason);
    } else if (command === 'monitor') {
        monitorAgainAt = now() + 1000;
    }
}

const talkId = (t: Person & { channel: number }) => `${t.agency}|${t.channel}|${t.user}`;

function noteTalk(agency: string, channel: number, user: string, heard = false): LogEntry {
    // Our own all call comes back as talk on every talkgroup: one entry
    const target = talkTarget.value;
    if (user === store.me?.username && target?.allcall && target.agency === agency) {
        const row = store.channels.find((c) => c.agency === agency && c.channel === channel);
        if (!row || row.kind === 'talkgroup') channel = ALL_CALL;
    }
    const id = talkId({ agency, channel, user });
    const entry = talkSeen.get(id)?.entry ?? logTalk({ agency, channel, user });
    if (!talkSeen.has(id)) store.talks.push({ agency, channel, user, start: now(), heard });
    else if (heard) {
        const talk = store.talks.find((t) => talkId(t) === id);
        if (talk && !talk.heard) talk.heard = true;
    }
    talkSeen.set(id, { at: now(), entry });
    talkGoesOn(entry, heard);
    return entry;
}

function showReceiving(who: string): void {
    receivingUntil = now() + RECEIVING_MS;
    if (store.receiving !== who) store.receiving = who;
}

function onFrame(frame: Frame): void {
    switch (frame.type) {
        case 'audio': {
            const entry = noteTalk(frame.agency, frame.channel, frame.sender, true);
            if (engine?.running) keepSound(entry, frame.opus);
            showReceiving(`${unitLabel(frame.agency, frame.sender)} · ${channelName(frame.agency, frame.channel)}`);
            play(`${frame.agency}/${frame.sender}`, { agency: frame.agency, user: frame.sender }, frame.opus);
            return;
        }
        case 'direct-audio': {
            const from = { agency: frame.agency, user: frame.sender };
            if (store.replyTo?.user !== from.user || store.replyTo.agency !== from.agency) store.replyTo = from;
            showReceiving(`${unitLabel(from.agency, from.user)} · Direct to you`);
            replyUntil = now() + REPLY_MS;
            play(`direct:${frame.agency}/${frame.sender}`, from, frame.opus);
            return;
        }
        default:
            onPttAnswer(frame);
    }
}

// --- Emergencies ---------------------------------------------------------------

function onEmergency(message: EmergencyMessage): void {
    const key = emergencyKey(message);
    emergenciesTold.add(key);
    const i = store.emergencies.findIndex((e) => emergencyKey(e) === key);
    const merged = mergeEmergency(store.emergencies[i], message);
    if (store.emergencies[i]?.active !== merged.active) logEmergency(merged, merged.active, merged.at);
    if (i < 0) store.emergencies.push(merged);
    else store.emergencies[i] = merged;
    soundAlarm();
}

/** Only from a click. It silences this console; the server and other consoles are not told, as on Command */
export function acknowledge(key: string): void {
    const e = store.emergencies.find((other) => emergencyKey(other) === key);
    if (e?.active) e.acked = true;
    soundAlarm();
}

export function dismiss(key: string): void {
    store.emergencies = store.emergencies.filter((e) => e.active || emergencyKey(e) !== key);
}

/** Repeats while an emergency is open, and starts late if the browser held the sound back */
function soundAlarm(): void {
    if (!store.emergencies.some(isOpen)) {
        if (alarmAt !== -Infinity) engine?.stopAlarm();
        alarmAt = -Infinity;
    } else if (engine?.running && alarmDue(alarmAt, now())) {
        alarmAt = now();
        engine.alarm();
    }
}

// --- Messages, status and the radio log ----------------------------------------

/** Not sent while disconnected. It comes back as a message once the server has it */
export function sendText(text: string, to: Address): boolean {
    if (store.status !== 'on' || socket?.readyState !== WebSocket.OPEN) return false;
    send({ type: 'message', text, ...to });
    return true;
}

/** The person can see them: the units are told so */
export function readMessages(): void {
    if (store.status !== 'on' || document.visibilityState !== 'visible' || !document.hasFocus()) return;
    const ids = readAll();
    if (ids.length) send({ type: 'read', ids });
}

function onStatus(m: { agency: string; user: string; code: number; name?: string; by?: string }): void {
    const unit = store.units.find((u) => u.agency_id === m.agency && u.username === m.user);
    if (unit) unit.status = m.code ? { code: m.code, name: m.name } : null;
    logStatus({ agency: m.agency, channel: unit?.channel ?? 0, user: m.user }, `Status: ${m.name || 'cleared'}${m.by ? ` (by ${m.by})` : ''}`);
}

/**
 * Plays something again, or stops it if it plays already. One at a time, over
 * the radio's volume; what comes in live is heard as well. Throws what `get`
 * throws, unless nobody waits for it any more
 */
export async function replay(key: string, get: () => Promise<Packet[]>): Promise<'done' | 'nothing'> {
    const again = store.replaying === key;
    stopReplay();
    const out = engine;
    if (!out || press || again) return 'done';
    const mine = replays;
    store.replaying = key; // so that a second click stops it while it loads
    out.resume();
    try {
        const sound = await decodeOpus(await get());
        if (mine !== replays) return 'done';
        if (sound.samples.length) await out.replay(sound);
        return sound.samples.length ? 'done' : 'nothing';
    } catch (err) {
        if (mine !== replays) return 'done';
        throw err;
    } finally {
        if (mine === replays) store.replaying = '';
    }
}

export function stopReplay(): void {
    replays++;
    engine?.stopReplay();
    store.replaying = '';
}

/** A request was told that nobody is signed in: then go back to signing in */
export async function checkSignIn(): Promise<void> {
    const mine = attempt;
    const origin = address.value;
    if (store.status !== 'on' || (await whoAmI(origin)).kind !== 'signed-out') return;
    if (mine === attempt && store.status === 'on') void connect(origin);
}

// --- Channels ------------------------------------------------------------------

/**
 * Puts this connection on the selected channel, with everything that goes
 * with it. Nothing can key before the server said yes to it (`tuning`).
 */
function tune(): void {
    const target = talkTarget.value;
    void unkey();
    tunedOnce = true;
    channelAgainAt = 0;
    store.tunedKey = target ? store.talkKey : '';
    store.tuning = !!target && answers !== 'no';
    if (target) {
        channelAskedAt = now();
        send({ type: 'channel', agency: target.agency, channel: target.channel, ...(target.allcall ? { allcall: true } : {}) });
    }
    // After the channel: a channel change ends direct talk on the server
    if (store.direct) askDirect(store.direct);
    monitorSent = '';
    sendMonitor();
}

function onChannelAnswer(answer: { ok: boolean; agency: string; channel: number; allcall?: boolean; why?: string }): void {
    answers = 'yes';
    const key = answer.allcall ? allCallKey(answer.agency) : channelKey(answer);
    if (key !== store.tunedKey) return; // to an older choice
    store.tuning = false;
    if (answer.ok) return;

    // The server is on no channel now
    if (!store.direct) void unkey();
    notify(`${talkTarget.value?.name ?? 'Channel'}: ${answer.why || 'refused'}. Pick another channel.`);
    store.talkKey = '';
    store.tunedKey = '';
    mayPick = false;
}

/** Sends again what was refused for the moment, or what got no answer */
function watchTuning(t: number): void {
    const late = store.tuning && !channelAgainAt && t - channelAskedAt > ANSWER_TIMEOUT_MS;
    if (late && answers === 'unknown') {
        // An older server. Should it be a slow new one: every press names its target, and the server checks it
        answers = 'no';
        store.tuning = false;
    } else if (late || (channelAgainAt && t > channelAgainAt)) {
        tune();
    }
    const unanswered = answers === 'yes' && monitorAnswersDue > 0 && t - monitorAskedAt > ANSWER_TIMEOUT_MS;
    if (unanswered || (monitorAgainAt && t > monitorAgainAt)) {
        monitorAgainAt = 0;
        monitorSent = '';
        monitorAnswersDue = 0;
        sendMonitor();
    }
}

/** Selects what to talk on: a channel, or all of an agency's (`allCallKey`) */
export function selectChannel(key: string): void {
    const target = targetOf(key);
    if (store.status !== 'on') return;
    if (key.endsWith(`:${EMERGENCY_CHANNEL}`)) return notify('The emergency channel is listen-only. It is always heard here.');
    if (!target) return;
    if (key === store.talkKey) return backToChannel();
    void unkey();
    store.direct = undefined;
    store.talkKey = key;
    save(TALK_KEY, key);
    tune();
}

export function toggleListen(c: Channel): void {
    const key = channelKey(c);
    if (store.listen.includes(key)) {
        store.listen = store.listen.filter((other) => other !== key);
    } else if (listenShown().length >= MAX_LISTEN) {
        notify(`At most ${MAX_LISTEN} channels can be listened to.`);
        return;
    } else {
        store.listen.push(key);
    }
    save(LISTEN_KEY, JSON.stringify(store.listen));
    sendMonitor();
}

/** Chosen channels the server lists for us now */
const listenShown = () => store.channels.map(channelKey).filter((key) => store.listen.includes(key));

function sendMonitor(): void {
    if (!tunedOnce) return;
    const keys = listenShown().slice(0, MAX_LISTEN);
    if (monitorSent === JSON.stringify(keys)) return;
    monitorSent = JSON.stringify(keys);
    monitorAskedAt = now();
    monitorAnswersDue++;
    send({ type: 'monitor', keys });
}

function onMonitorAnswer(kept: string[]): void {
    answers = 'yes';
    monitorAnswersDue = Math.max(0, monitorAnswersDue - 1);
    if (monitorAnswersDue) return; // a newer list is on its way
    const missing = (JSON.parse(monitorSent || '[]') as string[]).filter((key) => !kept.includes(key));
    if (!missing.length) return;
    // Do not show as listened to what is not heard
    store.listen = store.listen.filter((key) => !missing.includes(key));
    monitorSent = JSON.stringify(listenShown().slice(0, MAX_LISTEN));
    notify('MeshRelay did not accept every channel you listen to.');
}

// --- Direct talk ---------------------------------------------------------------

const isDirect = (p: Person) => !!store.direct && store.direct.agency === p.agency && store.direct.user === p.user;

export function talkDirect(p: Person): void {
    if (store.status !== 'on' || isDirect(p)) return;
    void unkey();
    store.notice = '';
    askDirect(p);
}

function askDirect(p: Person): void {
    store.direct = { agency: p.agency, user: p.user, ready: false };
    directAskedAt = now();
    send({ type: 'direct', agency: p.agency, user: p.user });
}

/**
 * The unit was lost: back to the channel, as on the Command page. A press
 * that was held has ended; the next one names the channel, and the server
 * refuses it if that is not where it would go.
 */
function endDirect(why: string): void {
    void unkey();
    store.direct = undefined;
    notify(talkTarget.value ? `${why} Talking on ${talkTarget.value.name} again.` : why);
}

export function backToChannel(): void {
    if (!store.direct) return;
    void unkey();
    store.direct = undefined;
    send({ type: 'direct', user: '' });
}

// --- Push to talk --------------------------------------------------------------

/** Only from a press of the talk button or key */
export function key(): void {
    if (press || !engine || talkBlocked.value) return; // the talk button shows why
    if (now() < pauseUntil) return; // the limit's own text says to wait

    if (store.replaying) stopReplay(); // it must not go out over the microphone
    const mine: Press = { startedAt: now(), granted: false, lastSampleAt: now(), checkedAt: Date.now(), held: [], sent: 0, ending: false };
    try {
        // The server only takes audio after "down", so nothing is sent before it
        engine.startCapture(
            (opus) => onPacket(mine, opus),
            () => { if (press === mine) void unkey('The microphone stopped working. Press again.'); }
        );
    } catch {
        void engine.stopCapture(false);
        return notify('The microphone could not be started.');
    }
    press = mine;
    store.notice = '';
    store.tx = 'asking';
    store.txHolder = '';
    store.txSeconds = 0;
    store.txStopped = '';
    store.txTo = store.direct?.user ?? '';
    send({ type: 'ptt', down: true, ...target() });
}

/** Where the person sees they talk to: the server refuses the press if it would go anywhere else */
function target(): Record<string, unknown> {
    if (store.direct) return { target: 'direct', unit: { agency: store.direct.agency, user: store.direct.user } };
    const c = talkTarget.value;
    return { target: 'channel', agency: c?.agency, channel: c?.channel, ...(c?.allcall ? { allcall: true } : {}) };
}

/** The button came up: finish the last syllable, then stop */
export async function release(): Promise<void> {
    const mine = press;
    if (!mine || mine.ending) return;
    if (!mine.granted) return unkey();
    mine.ending = true;
    await engine?.stopCapture(true);
    if (press !== mine) return; // stopped harder in the meantime
    for (const opus of mine.held) sendPacket(opus);
    void unkey();
}

/** Stops transmitting now. Safe to call at any time */
export async function unkey(why = '', showFor = STOPPED_MS): Promise<void> {
    if (!press) return;
    press = undefined;
    store.tx = 'idle';
    store.txStopped = why;
    stoppedUntil = now() + showFor;
    // First the server, then the microphone: a fault there must not delay this
    send({ type: 'ptt', down: false });
    await engine?.stopCapture(false);
}

function onPacket(mine: Press, opus: Uint8Array): void {
    if (press !== mine) return;
    mine.lastSampleAt = now();
    watchPress(mine, mine.lastSampleAt);
    if (press !== mine) return;
    if (store.tx === 'waiting') return; // in line: this would not be heard

    mine.held.push(opus);
    if (!mine.granted) {
        if (mine.held.length > MAX_HELD_PACKETS) mine.held.shift();
        return;
    }
    // Speech from before the grant catches up at 1.5 times real time, not in a burst
    const count = mine.sent++ % 2 ? 2 : 1;
    for (const next of mine.held.splice(0, count)) sendPacket(next);
}

function sendPacket(opus: Uint8Array): void {
    if (socket?.readyState === WebSocket.OPEN) socket.send(microphoneFrame(opus));
}

/** Checked four times a second and at every packet, so neither can stall it alone */
function watchPress(mine: Press, t: number): void {
    const before = mine.checkedAt;
    mine.checkedAt = Date.now();
    store.txSeconds = Math.floor((t - mine.startedAt) / 1000);
    if (mine.checkedAt - before > ASLEEP_MS) {
        // Whoever held the button may have let go meanwhile, unnoticed
        void unkey('Stopped because the computer or the page was asleep. Press again.');
    } else if (t - mine.startedAt >= MAX_KEY_MS) {
        pauseUntil = t + PAUSE_AFTER_LIMIT_MS;
        void unkey(limitText());
    } else if (!mine.granted && store.tx === 'asking' && t - mine.startedAt > GRANT_TIMEOUT_MS) {
        void unkey('MeshRelay did not answer. You were not heard.');
    } else if (!mine.ending && t - mine.lastSampleAt > MIC_SILENT_MS) {
        void unkey('No sound came from the microphone.');
    } else if ((socket?.bufferedAmount ?? 0) > MAX_UNSENT_BYTES) {
        // "Up" would queue behind the audio, so end the connection instead
        void unkey('The connection is too slow to talk.');
        lost('');
    }
}

function onPttAnswer(frame: Exclude<Frame, { type: 'audio' | 'direct-audio' }>): void {
    if (!press || press.ending) return; // crossed with the release

    if (frame.type === 'granted') {
        if (!store.direct && frame.channel !== tunedChannel()) return void unkey('MeshRelay answered for another channel. Press again.');
        if (store.tx === 'waiting') press.held = []; // said while in line
        press.granted = true;
        store.tx = frame.queue > 0 ? 'recording' : 'talking';
        store.txHolder = '';
        store.txQueue = frame.queue;
        return;
    }
    if (frame.type === 'denied' && frame.queue > 0) {
        press.granted = false;
        press.held = [];
        store.tx = 'waiting';
        store.txHolder = frame.text;
        store.txQueue = frame.queue;
        return;
    }
    const limit = frame.type === 'preempted' && frame.by === TX_LIMIT_BY;
    if (limit) pauseUntil = now() + PAUSE_AFTER_LIMIT_MS;
    if (limit) void unkey(limitText());
    else void unkey(frame.type === 'denied' ? denial(frame) : `Interrupted by ${frame.by || 'a higher priority user'}`, REFUSAL_MS);
    // The server is somewhere else than we show: say again where we want to be
    if (frame.type === 'denied' && (frame.channel < 0 || frame.text.startsWith('Not sent:'))) tune();
}

/** All Call is granted as channel 0 */
const tunedChannel = () => talkTarget.value?.channel;

function denial(frame: { reason: number; text: string }): string {
    if (frame.text.startsWith('Not sent:')) return frame.text;
    if (store.direct) return `Cannot talk to ${frame.text || store.direct.user}`;
    if (frame.reason === DENY_NO_PERMISSION) return frame.text || 'Not allowed to talk on this channel';
    return `Channel busy${frame.reason === DENY_QUEUE_FULL ? ', the queue is full' : ''}${frame.text ? ` — ${frame.text} is talking` : ''}`;
}

const limitText = () => `Transmit limit: 60 seconds${store.direct ? ' talking to a unit' : ''}. Release, wait 2 seconds and key again.`;
