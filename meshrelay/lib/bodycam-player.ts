// Plays one unit's body cam in a <video>, the way the Command page does
// (web/bodycam-player.js on the server): fragmented MP4 from the MeshRelay
// server over a WebSocket. The media server is not contacted from here, and
// the stream's login never reaches this page.
import { BODYCAM_PATH, BODYCAM_STREAM_PATH } from './paths.ts';
import { consoleQuery, whoAmI } from './server.ts';
import type { Me } from './server.ts';
import type { Person } from './session.ts';

const RETRY_MS = [2000, 4000, 8000, 16000];
const INFO_TIMEOUT_MS = 8000;
const LIVE_LAG_S = 2; // behind the newest frame before jumping ahead
const KEEP_BEHIND_S = 10; // played video kept in the buffer

/** The server's words for what no retry can fix */
const FINAL = [
    'This stream\'s video format cannot be shown in the console',
    'The media server refused the stream login',
    'You can no longer see this unit',
    'Too many body cams are being watched for this agency',
    'Too many consoles are watching this body cam',
];
const FORMAT = 'this browser cannot play this stream\'s video format';

/** What the server says of a stream */
export type StreamInfo = {
    protocol?: string;
    read_protocol?: string;
    /** With the password as XX */
    display_url?: string;
    error?: string;
    code?: string;
};

export type StateKind = '' | 'live' | 'error';
export type Hooks = {
    state: (text: string, kind: StateKind) => void;
    info: (info: StreamInfo) => void;
    sound: (has: boolean) => void;
    /** The browser plays it only without sound until there is a click */
    silenced: () => void;
    /** Only MeshRelay Command can play it */
    onlyOnCommand: () => void;
    /** Whether the unit still has its camera on */
    stillOn: () => boolean;
};

type StreamStart = { codec?: string; audio?: string; error?: string };
type MediaSourceClass = typeof MediaSource;

export class BodycamPlayer {
    private readonly video: HTMLVideoElement;
    private readonly server: string;
    private readonly query: string;
    private readonly hooks: Hooks;
    private closed = false;
    private tries = 0;
    private timer?: ReturnType<typeof setTimeout>;
    private noAudio = false;
    private socket?: WebSocket;
    private mediaUrl = '';

    constructor(video: HTMLVideoElement, server: string, unit: Person, me: Me | undefined, hooks: Hooks) {
        this.video = video;
        this.server = server;
        this.query = `?${consoleQuery({ agency: unit.agency, unit: unit.user }, me)}`;
        this.hooks = hooks;
        void this.connect();
    }

    /** Ends it and lets go of everything. Safe to call twice */
    stop(): void {
        this.closed = true;
        clearTimeout(this.timer);
        this.hangUp();
    }

    private hangUp(): void {
        const { socket } = this;
        this.socket = undefined;
        if (socket) {
            socket.onmessage = socket.onclose = null;
            socket.close();
        }
        if (this.mediaUrl) URL.revokeObjectURL(this.mediaUrl);
        this.mediaUrl = '';
        if (this.video.hasAttribute('src')) {
            this.video.removeAttribute('src');
            this.video.load();
        }
    }

    private fail(why: string): void {
        this.hangUp();
        this.hooks.state(`Could not connect: ${why}`, 'error');
    }

    /** Another try while the unit still reports its camera on */
    private retry(why: string): void {
        if (this.closed) return;
        this.hangUp();
        if (!this.hooks.stillOn()) return this.hooks.state('Stream ended', '');
        const delay = RETRY_MS[this.tries++];
        if (!delay) return this.fail(why);
        this.hooks.state(`Could not connect: ${why}. Trying again in ${delay / 1000} s`, 'error');
        this.timer = setTimeout(() => void this.connect(), delay);
    }

    private async connect(): Promise<void> {
        this.hooks.state('Connecting', '');
        let res: Response;
        let info: StreamInfo;
        try {
            // No headers: they would cause a preflight, which carries no cookies
            res = await fetch(this.server + BODYCAM_PATH + this.query, {
                credentials: 'include',
                mode: 'cors',
                cache: 'no-store',
                signal: AbortSignal.timeout(INFO_TIMEOUT_MS),
            });
            info = await res.json().catch(() => ({})) as StreamInfo;
        } catch {
            // An older server does not let this page read that answer, which looks
            // like a lost connection. Then who-am-I still answers
            const reachable = (await whoAmI(this.server)).kind === 'ok';
            if (this.closed) return;
            if (!reachable) return this.retry('MeshRelay did not answer');
            this.hooks.state('This MeshRelay server is too old for body cam in CloudTAK', 'error');
            return this.hooks.onlyOnCommand();
        }
        if (this.closed) return;
        if (res.status === 401) return this.fail('you are signed out of MeshRelay');
        if (res.status === 404) return this.hooks.state(`Not streaming: ${info.error || 'the body cam is off'}`, 'error');
        if (res.status === 409 && info.code !== 'agency_changed') this.hooks.onlyOnCommand();
        if (!res.ok) return this.fail(info.error || String(res.status));

        this.hooks.info(info);
        this.playRelay();
    }

    private play(): void {
        this.video.play().catch((err: unknown) => {
            if (!(err instanceof DOMException) || err.name !== 'NotAllowedError' || this.video.muted) return;
            this.video.muted = true;
            this.hooks.silenced();
            this.video.play().catch(() => {});
        });
    }

    /** Comes as a text message {codec, audio?}, the init segment, then the fragments */
    private playRelay(): void {
        const MS = (window.MediaSource ?? (window as { ManagedMediaSource?: MediaSourceClass }).ManagedMediaSource) as MediaSourceClass | undefined;
        if (!MS) return this.fail('this browser cannot play this video');

        let socket: WebSocket;
        try {
            socket = new WebSocket(this.server.replace(/^https:/, 'wss:') + BODYCAM_STREAM_PATH + this.query + (this.noAudio ? '&audio=0' : ''));
        } catch {
            return this.retry('the browser refused the connection');
        }
        socket.binaryType = 'arraybuffer';
        this.socket = socket;

        const { video } = this;
        const mine = () => this.socket === socket;
        let queue: ArrayBuffer[] = [];
        let buffer: SourceBuffer | undefined;
        let received = 0;
        let serverError = '';

        const pump = () => {
            if (!mine() || !buffer || buffer.updating || !queue.length) return;
            try {
                const kept = buffer.buffered;
                // With sound, only what has both can play
                const playable = video.buffered.length ? video.buffered : kept;
                if (playable.length) {
                    const start = playable.start(playable.length - 1);
                    const end = playable.end(playable.length - 1);
                    if (video.currentTime < start || end - video.currentTime > LIVE_LAG_S) video.currentTime = Math.max(start, end - 0.3);
                }
                if (kept.length && video.currentTime - kept.start(0) > KEEP_BEHIND_S + 5) {
                    buffer.remove(kept.start(0), video.currentTime - KEEP_BEHIND_S); // then pumps again
                    return;
                }
                const next = queue.shift();
                if (next) buffer.appendBuffer(next);
            } catch (err) {
                if (err instanceof DOMException && err.name === 'QuotaExceededError') queue = [];
                else this.retry('this browser could not play the video');
            }
        };

        const begin = (start: StreamStart) => {
            const clean = (codec: string) => codec.replace(/[^A-Za-z0-9.]/g, '');
            const videoOnly = `video/mp4; codecs="${clean(start.codec ?? '')}"`;
            const audio = this.noAudio ? '' : clean(start.audio ?? '');
            const type = audio ? `${videoOnly.slice(0, -1)}, ${audio}"` : videoOnly;
            if (!MS.isTypeSupported(type)) {
                if (!audio || !MS.isTypeSupported(videoOnly)) return this.fail(FORMAT);
                this.noAudio = true;
                this.hangUp();
                return this.playRelay();
            }
            this.hooks.sound(!!audio);
            const source = new MS();
            if (MS !== window.MediaSource) video.disableRemotePlayback = true; // the managed kind needs it
            source.addEventListener('sourceopen', () => {
                if (!mine()) return;
                try {
                    buffer = source.addSourceBuffer(type);
                    buffer.addEventListener('updateend', pump);
                } catch {
                    return this.fail(FORMAT);
                }
                pump();
            }, { once: true });
            this.mediaUrl = URL.createObjectURL(source);
            video.src = this.mediaUrl;
        };

        socket.onmessage = ({ data }: MessageEvent<string | ArrayBuffer>) => {
            if (typeof data === 'string') {
                let message: StreamStart;
                try {
                    message = JSON.parse(data) as StreamStart;
                } catch {
                    return;
                }
                if (message.error) serverError = String(message.error);
                else if (message.codec && !this.mediaUrl) begin(message);
                return;
            }
            queue.push(data);
            if (++received === 2) { // the first is the init segment
                this.tries = 0;
                this.hooks.state('Live', 'live');
                this.play();
            }
            pump();
        };
        socket.onclose = () => {
            if (FINAL.includes(serverError)) this.fail(serverError);
            else this.retry(serverError ? serverError.charAt(0).toLowerCase() + serverError.slice(1) : 'the connection to MeshRelay closed');
        };
    }
}
