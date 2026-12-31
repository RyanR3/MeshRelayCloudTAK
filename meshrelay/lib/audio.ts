// Sound in and out: Opus, 16 kHz mono, 20 ms a packet, through the browser's
// own codecs. Nothing here knows about channels or push to talk.
import workletSource from './audio-worklet.js?raw';
import { OPUS_RATE as RATE } from './opus.ts';
import type { Sound } from './opus.ts';

const FRAME = 320; // 20 ms
const FRAME_US = 20000;
const DECODER_IDLE_MS = 10000;
const FLUSH_LIMIT_MS = 100;
const MAX_ENCODER_QUEUE = 25;

export function audioSupported(): boolean {
    return 'AudioDecoder' in window && 'AudioEncoder' in window && 'AudioWorkletNode' in window;
}

/** Converts a stream of blocks between sample rates without gaps at the block edges */
export class Resampler {
    private step: number;
    private tail = new Float32Array(0);
    private at = 0;

    constructor(from: number, to: number) {
        this.step = from / to;
    }

    push(block: Float32Array): Float32Array<ArrayBuffer> {
        if (this.step === 1) return new Float32Array(block);

        const input = new Float32Array(this.tail.length + block.length);
        input.set(this.tail);
        input.set(block, this.tail.length);

        const out: number[] = [];
        const span = Math.max(this.step, 1);
        while (this.at + span + 1 <= input.length) {
            out.push(this.step > 1 ? average(input, this.at, this.at + this.step) : between(input, this.at));
            this.at += this.step;
        }
        const used = Math.min(Math.floor(this.at), input.length);
        this.tail = input.slice(used);
        this.at -= used;
        return new Float32Array(out);
    }
}

function between(input: Float32Array, at: number): number {
    const i = Math.floor(at);
    return input[i] + (input[i + 1] - input[i]) * (at - i);
}

/** Mean over a stretch, counting the samples at its ends in part: a plain low-pass */
function average(input: Float32Array, from: number, to: number): number {
    let sum = 0;
    for (let i = Math.floor(from); i < to; i++) {
        sum += input[i] * (Math.min(i + 1, to) - Math.max(i, from));
    }
    return sum / (to - from);
}

type Talker = { decoder: AudioDecoder; timestamp: number; heard: number };
type Capture = { encoder: AudioEncoder; stop: () => void; finish: () => void };

export class AudioEngine {
    private ctx = new AudioContext({ latencyHint: 'interactive' });
    private gain = this.ctx.createGain();
    /** For the wave drawing: what is heard, and the microphone while talking */
    readonly heard = this.ctx.createAnalyser();
    spoken?: AnalyserNode;
    private player?: AudioWorkletNode;
    private talkers = new Map<string, Talker>();
    private stream?: MediaStream;
    private capture?: Capture;
    private closed = false;

    private alarmTones: OscillatorNode[] = [];
    private replayed?: AudioBufferSourceNode;
    private replays = 0;

    /** Construct inside a click: browsers keep sound off until then */
    constructor(private events: { state: () => void; microphoneLost: () => void }) {
        this.ctx.onstatechange = () => this.events.state();
        this.gain.connect(this.ctx.destination);
        this.heard.fftSize = 256;
        this.gain.connect(this.heard);
        this.resume();
    }

    async load(): Promise<void> {
        const url = URL.createObjectURL(new Blob([workletSource], { type: 'text/javascript' }));
        try {
            await this.ctx.audioWorklet.addModule(url);
        } finally {
            URL.revokeObjectURL(url);
        }
        if (this.closed) return;
        this.player = new AudioWorkletNode(this.ctx, 'meshrelay-player', { numberOfInputs: 0, outputChannelCount: [1] });
        this.player.connect(this.gain);
        this.events.state();
    }

    get running(): boolean {
        return !!this.player && this.ctx.state === 'running';
    }

    get microphoneReady(): boolean {
        return this.stream?.getAudioTracks()[0]?.readyState === 'live';
    }

    resume(): void {
        void this.ctx.resume().catch(() => undefined);
    }

    set volume(value: number) {
        this.gain.gain.value = value;
    }

    /** Command's emergency alarm, once: three two-tone beeps in 1.5 s, whatever the volume is set to */
    alarm(): void {
        this.stopAlarm();
        const start = this.ctx.currentTime;
        for (let i = 0; i < 3; i++) {
            const at = start + i * 0.5;
            const tone = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            tone.type = 'square';
            tone.frequency.setValueAtTime(960, at);
            tone.frequency.setValueAtTime(720, at + 0.2);
            gain.gain.setValueAtTime(0.12, at);
            gain.gain.setValueAtTime(0, at + 0.4);
            tone.connect(gain).connect(this.ctx.destination);
            tone.start(at);
            tone.stop(at + 0.42);
            this.alarmTones.push(tone);
        }
    }

    /** Cuts an alarm that is still sounding */
    stopAlarm(): void {
        for (const tone of this.alarmTones) tone.stop();
        this.alarmTones = [];
    }

    /** Command's two notes for a new message */
    chime(): void {
        const start = this.ctx.currentTime;
        for (const [i, pitch] of [880, 1320].entries()) {
            const at = start + i * 0.12;
            const tone = this.ctx.createOscillator();
            const gain = this.ctx.createGain();
            tone.frequency.value = pitch;
            gain.gain.setValueAtTime(0.08, at);
            gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.18);
            tone.connect(gain).connect(this.ctx.destination);
            tone.start(at);
            tone.stop(at + 0.2);
        }
    }

    /** Plays one transmission; answers when it is over: false if it was stopped */
    async replay({ samples, rate }: Sound): Promise<boolean> {
        this.stopReplay();
        const mine = this.replays;
        const buffer = this.ctx.createBuffer(1, samples.length, rate);
        buffer.copyToChannel(samples, 0);
        const source = this.ctx.createBufferSource();
        source.buffer = buffer;
        source.connect(this.gain);
        this.replayed = source;
        await new Promise<void>((resolve) => {
            source.onended = () => resolve();
            source.start();
        });
        return mine === this.replays;
    }

    stopReplay(): void {
        this.replays++;
        this.replayed?.stop();
        this.replayed = undefined;
    }

    /** Plays one packet; each talker has a decoder and a queue of its own */
    play(id: string, opus: Uint8Array<ArrayBuffer>): void {
        if (!this.running) return; // thrown away, never saved up
        let talker = this.talkers.get(id);
        if (!talker) {
            talker = { decoder: this.makeDecoder(id), timestamp: 0, heard: 0 };
            this.talkers.set(id, talker);
        }
        talker.heard = performance.now();
        try {
            talker.decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: talker.timestamp, data: opus }));
            talker.timestamp += FRAME_US;
        } catch {
            this.dropTalker(id);
        }
    }

    private makeDecoder(id: string): AudioDecoder {
        let resampler: Resampler | undefined;
        const decoder = new AudioDecoder({
            output: (data) => {
                const pcm = new Float32Array(data.numberOfFrames);
                data.copyTo(pcm, { planeIndex: 0, format: 'f32-planar' });
                resampler ??= new Resampler(data.sampleRate, this.ctx.sampleRate);
                data.close();
                const samples = resampler.push(pcm);
                if (samples.length) this.player?.port.postMessage({ id, samples }, [samples.buffer]);
            },
            error: () => this.dropTalker(id), // the next packet makes a new one
        });
        decoder.configure({ codec: 'opus', sampleRate: RATE, numberOfChannels: 1 });
        return decoder;
    }

    private dropTalker(id: string): void {
        const talker = this.talkers.get(id);
        this.talkers.delete(id);
        if (talker && talker.decoder.state !== 'closed') talker.decoder.close();
    }

    /** Call now and then: closes the decoders of talkers who went quiet */
    tidy(): void {
        const now = performance.now();
        for (const [id, talker] of this.talkers) {
            if (now - talker.heard > DECODER_IDLE_MS) this.dropTalker(id);
        }
    }

    /** The track stays switched off except while capturing */
    async openMicrophone(): Promise<void> {
        const stream = await navigator.mediaDevices.getUserMedia({
            audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        const track = stream.getAudioTracks()[0];
        if (this.closed) {
            track.stop(); // went off duty while the browser was asking
            return;
        }
        this.releaseMicrophone();
        track.enabled = false;
        track.onended = () => {
            if (this.stream !== stream) return;
            this.releaseMicrophone();
            this.events.microphoneLost();
        };
        this.stream = stream;
    }

    private releaseMicrophone(): void {
        for (const track of this.stream?.getTracks() ?? []) track.stop();
        this.stream = undefined;
    }

    startCapture(onPacket: (opus: Uint8Array) => void, onFault: () => void): void {
        const track = this.stream?.getAudioTracks()[0];
        if (!this.stream || !track || this.capture) throw new Error('microphone not ready');

        const encoder = new AudioEncoder({
            output: (chunk) => {
                const opus = new Uint8Array(chunk.byteLength);
                chunk.copyTo(opus);
                onPacket(opus);
            },
            error: onFault,
        });
        encoder.configure({
            codec: 'opus', sampleRate: RATE, numberOfChannels: 1, bitrate: 24000,
            opus: { frameDuration: FRAME_US, complexity: 5 },
        });

        const resampler = new Resampler(this.ctx.sampleRate, RATE);
        const frame = new Float32Array(FRAME);
        let filled = 0;
        let timestamp = 0;
        const encode = () => {
            const data = new AudioData({
                format: 'f32', sampleRate: RATE, numberOfFrames: FRAME, numberOfChannels: 1, timestamp, data: frame,
            });
            timestamp += FRAME_US;
            filled = 0;
            encoder.encode(data);
            data.close();
        };

        const source = this.ctx.createMediaStreamSource(this.stream);
        const node = new AudioWorkletNode(this.ctx, 'meshrelay-capture', { outputChannelCount: [1] });
        const sink = this.ctx.createGain(); // keeps the node running, never audible
        sink.gain.value = 0;
        node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
            try {
                if (encoder.encodeQueueSize > MAX_ENCODER_QUEUE) throw new Error('encoder too slow');
                for (const sample of resampler.push(data)) {
                    frame[filled++] = sample;
                    if (filled === FRAME) encode();
                }
            } catch {
                onFault();
            }
        };

        this.capture = {
            encoder,
            stop: () => {
                track.enabled = false;
                node.port.onmessage = null;
                source.disconnect();
                node.disconnect();
                this.spoken = undefined;
                sink.disconnect();
            },
            finish: () => {
                if (!filled) return;
                frame.fill(0, filled);
                encode();
            },
        };
        this.spoken = this.ctx.createAnalyser();
        this.spoken.fftSize = 256;
        source.connect(this.spoken);
        source.connect(node).connect(sink).connect(this.ctx.destination);
        track.enabled = true;
    }

    /** Cuts the microphone at once; `flush` then waits briefly for the last syllable's packets */
    async stopCapture(flush: boolean): Promise<void> {
        const capture = this.capture;
        if (!capture) return;
        this.capture = undefined;
        capture.stop();
        try {
            if (flush && capture.encoder.state === 'configured') {
                capture.finish();
                await Promise.race([
                    capture.encoder.flush(),
                    new Promise((resolve) => setTimeout(resolve, FLUSH_LIMIT_MS)),
                ]);
            }
        } catch {
            // the encoder failed: what it still held is lost
        }
        if (capture.encoder.state !== 'closed') capture.encoder.close();
    }

    close(): void {
        this.closed = true;
        this.stopAlarm();
        this.stopReplay();
        void this.stopCapture(false);
        this.releaseMicrophone();
        for (const id of [...this.talkers.keys()]) this.dropTalker(id);
        this.ctx.onstatechange = null;
        void this.ctx.close().catch(() => undefined);
    }
}
