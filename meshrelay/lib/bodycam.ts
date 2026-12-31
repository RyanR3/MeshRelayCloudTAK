// The body cam viewer: which unit it shows, its sound, and when it opens and
// closes by itself. The same rules as on the Command page. One unit at a time.
import { computed, effectScope, reactive, readonly, watch } from 'vue';
import { BodycamPlayer } from './bodycam-player.ts';
import type { StateKind, StreamInfo } from './bodycam-player.ts';
import { emergencyKey } from './emergencies.ts';
import type { Emergency } from './emergencies.ts';
import { bodycamWindow, map } from './host.ts';
import { BODYCAM_PAGE_PATH } from './paths.ts';
import { address } from './server.ts';
import { onRadioFrom, state } from './session.ts';
import type { Person } from './session.ts';

const DUCK_HOLD_MS = 1000; // the video plays a little behind the radio

const store = reactive({
    unit: undefined as Person | undefined,
    text: '',
    kind: '' as StateKind,
    hasSound: false,
    /** The person's choice, until the page is loaded again */
    soundOn: false,
    /** Sound is off for now: the unit is heard on the radio */
    ducked: false,
    /** How it gets here, empty until known */
    how: '',
    /** The password in it is XX */
    address: '',
    onlyOnCommand: false,
});
export const viewer = readonly(store);

let video: HTMLVideoElement | undefined;
let player: BodycamPlayer | undefined;
let duckTimer: ReturnType<typeof setTimeout> | undefined;
const poppedOut = new Map<string, Window>();
/** Emergencies whose video was opened, or offered, already */
const opened = new Set<string>();

const same = (a: Person | undefined, b: Person | undefined) => !!a && !!b && a.agency === b.agency && a.user === b.user;

export const isWatched = (p: Person) => same(store.unit, p);

/** While disconnected it is not known, so nothing is stopped for it */
function isOn(p: Person): boolean {
    return state.status !== 'on' || state.units.some((u) => u.agency_id === p.agency && u.username === p.user && !!u.bodycam);
}

function setState(text: string, kind: StateKind = ''): void {
    store.text = text;
    store.kind = kind;
}

function applySound(): void {
    if (video) video.muted = !store.soundOn || store.ducked;
}

// --- Playing --------------------------------------------------------------------

export function openBodycam(p: Person): void {
    const popup = poppedOut.get(emergencyKey(p));
    if (popup && !popup.closed) return popup.focus();
    stop();
    store.unit = { agency: p.agency, user: p.user };
    map.closePopup();
    bodycamWindow.open(`Body cam: ${p.user}`);
    start(); // or when the window has its video
}

export function closeBodycam(): void {
    stop();
    store.unit = undefined;
    bodycamWindow.close();
}

/** The window's video is there */
export function attach(element: HTMLVideoElement): void {
    stop();
    video = element;
    start();
}

/** The window is gone, or drawn anew for another screen size */
export function detach(): void {
    stop();
    video = undefined;
    if (!bodycamWindow.isOpen()) store.unit = undefined;
}

function start(): void {
    const { unit } = store;
    if (!video || !unit) return;
    applySound();
    player = new BodycamPlayer(video, address.value, unit, state.me, {
        state: setState,
        info: showInfo,
        sound: (has) => { store.hasSound = has; },
        silenced: () => { store.soundOn = false; },
        onlyOnCommand: () => { store.onlyOnCommand = true; },
        stillOn: () => isOn(unit),
    });
}

/** Lets go of the stream, and of what is known about it */
function stop(): void {
    player?.stop();
    player = undefined;
    clearTimeout(duckTimer);
    Object.assign(store, { ducked: false, hasSound: false, how: '', address: '', onlyOnCommand: false });
    setState('');
}

function end(): void {
    stop();
    setState('Stream ended');
}

function showInfo(info: StreamInfo): void {
    const via = info.read_protocol && info.read_protocol !== info.protocol ? `read over ${info.read_protocol} and ` : '';
    store.how = `Publishing over ${info.protocol || 'RTSP'}, ${via}shown here through MeshRelay`;
    store.address = info.display_url ?? '';
}

// --- What the person can do -------------------------------------------------------

export function toggleSound(): void {
    store.soundOn = !store.soundOn;
    applySound();
}

/**
 * MeshRelay's own page with this stream, for another screen. It starts without
 * sound: this page cannot pause it while the unit is on the radio.
 */
export function popOut(): void {
    const { unit } = store;
    if (!unit) return;
    const url = `${address.value}${BODYCAM_PAGE_PATH}?agency=${encodeURIComponent(unit.agency)}&unit=${encodeURIComponent(unit.user)}`;
    const popup = window.open(url, `bodycam:${encodeURIComponent(unit.agency)}:${encodeURIComponent(unit.user)}`, 'popup=yes,width=960,height=560,resizable=yes');
    if (!popup) return setState('The browser blocked the window. Allow pop-ups for this site, then press Pop out again', 'error');
    poppedOut.set(emergencyKey(unit), popup);
    popup.focus();
    closeBodycam();
}

// --- By itself --------------------------------------------------------------------

/** The unit's camera carries the same voice, a little later: not twice */
function duck(from: Person): void {
    if (!store.soundOn || !player || !isWatched(from)) return;
    clearTimeout(duckTimer);
    duckTimer = setTimeout(() => {
        store.ducked = false;
        applySound();
    }, DUCK_HOLD_MS);
    if (store.ducked) return;
    store.ducked = true;
    applySound();
}

/** MeshRelay emergencies of units with their camera on, oldest first */
const withVideo = computed(() => (state.status !== 'on' ? [] : state.emergencies
    .filter((e) => e.active && !e.tak && isOn(e))
    .toSorted((a, b) => a.at - b.at)));

/** Once for each emergency: what the person closes stays closed */
function openForEmergency(e: Emergency): void {
    const id = `${emergencyKey(e)}@${e.at}`;
    if (opened.has(id)) return;
    opened.add(id);
    const popup = poppedOut.get(emergencyKey(e));
    if (isWatched(e) || (popup && !popup.closed)) return;
    // Never takes the video from another emergency, nor covers the talk button on a phone
    if (state.emergencies.some((other) => other.active && isWatched(other)) || bodycamWindow.coversAll()) return;
    openBodycam(e);
}

function goOffDuty(): void {
    closeBodycam();
    for (const popup of poppedOut.values()) popup.close();
    poppedOut.clear();
    opened.clear();
}

/** Runs until the function it returns is called */
export function followBodycams(): () => void {
    const scope = effectScope(true);
    scope.run(() => {
        watch(withVideo, (list) => list.forEach(openForEmergency), { immediate: true });
        watch(() => !!store.unit && !isOn(store.unit), (gone) => { if (gone) end(); });
        // Another account may not see what this one did
        watch(
            () => (['off', 'superseded', 'sign-in'].includes(state.status) ? '' : `${state.me?.username ?? ''}|${state.me?.agency ?? ''}`),
            (_, before) => { if (before && before !== '|') goOffDuty(); }
        );
    });
    onRadioFrom(duck);
    window.addEventListener('pagehide', end);
    return () => {
        scope.stop();
        onRadioFrom(undefined);
        window.removeEventListener('pagehide', end);
        goOffDuty();
    };
}
