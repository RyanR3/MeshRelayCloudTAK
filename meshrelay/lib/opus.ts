// A whole transmission from its Opus packets
export const OPUS_RATE = 16000;
const FRAME_MS = 20;

type Bytes = Uint8Array<ArrayBuffer>;
/** `at`: when it arrived, in ms from the first one */
export type Packet = { data: Bytes; at: number };
export type Sound = { samples: Float32Array<ArrayBuffer>; rate: number };

/** What cannot be decoded is left out */
export async function decodeOpus(packets: readonly Packet[]): Promise<Sound> {
    const parts: Float32Array<ArrayBuffer>[] = [];
    let rate = OPUS_RATE;
    const decoder = new AudioDecoder({
        output: (data) => {
            const samples = new Float32Array(data.numberOfFrames);
            data.copyTo(samples, { planeIndex: 0, format: 'f32-planar' });
            rate = data.sampleRate;
            parts.push(samples);
            data.close();
        },
        error: () => {}, // what came before it is played
    });
    decoder.configure({ codec: 'opus', sampleRate: OPUS_RATE, numberOfChannels: 1 });
    try {
        packets.forEach(({ data }, i) => decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: i * FRAME_MS * 1000, data })));
        await decoder.flush();
    } catch {
        // a damaged packet closed it
    }
    if (decoder.state !== 'closed') decoder.close();

    // One packet gives one part, in order. Its time is the packet's: browsers
    // number what comes out as if there were no pauses
    return { samples: placeSound(parts.slice(0, packets.length).map((samples, k) => ({ samples, at: packets[k].at })), rate), rate };
}

/** A shorter hole is wobble and played on without a break */
const PAUSE_MIN_MS = 100;
/** A longer one is a damaged time and left out: the server splits at 1.5 s of silence */
const PAUSE_MAX_MS = 10 * 1000;
/** The server ends a recording at ten minutes: a later time is damaged */
const LAST_MS = 11 * 60 * 1000;

/**
 * Puts the parts on one track with the pauses between them, as Command does
 * (placeSound in web/dispatch.js). The times are when packets arrived, so they
 * wobble, and after a stall the late ones come all at once: only a hole that
 * the packets after it do not catch up is a pause.
 */
function placeSound(parts: { samples: Float32Array<ArrayBuffer>; at: number }[], rate: number): Float32Array<ArrayBuffer> {
    const toMs = (samples: number) => samples / rate * 1000;
    const long = parts.map(({ samples }) => toMs(samples.length));

    // A time that is too late, goes back, or that the next one goes back from
    // is damaged: that packet follows the one before
    let last = 0;
    const spoken = parts.map(({ at }, i) => {
        const next = parts[i + 1]?.at ?? Infinity;
        if (at <= LAST_MS && at >= last && !(at > next && next >= last)) last = at;
        return last;
    });
    // Early enough for all that came after it
    for (let i = parts.length - 2; i >= 0; i--) spoken[i] = Math.min(spoken[i], spoken[i + 1] - long[i]);

    let end = 0;
    let leftOut = 0; // ms
    const places = parts.map(({ samples }, i) => {
        let from = end;
        if (i && spoken[i] - spoken[i - 1] - long[i - 1] > PAUSE_MIN_MS) {
            from = Math.max(end, Math.round((spoken[i] - leftOut) / 1000 * rate));
            if (toMs(from - end) > PAUSE_MAX_MS) {
                leftOut += toMs(from - end);
                from = end;
            }
        }
        end = from + samples.length;
        return from;
    });
    const track = new Float32Array(end);
    parts.forEach(({ samples }, i) => track.set(samples, places[i]));

    // 2 ms fades, so that nothing clicks where the sound breaks off and comes back
    const fade = Math.round(rate / 500);
    for (let i = 1; i < parts.length; i++) {
        const before = parts[i - 1].samples.length;
        const stop = places[i - 1] + before;
        if (places[i] === stop) continue;
        for (let k = 0; k < fade; k++) {
            if (k < before) track[stop - 1 - k] *= k / fade;
            if (k < parts[i].samples.length) track[places[i] + k] *= k / fade;
        }
    }
    return track;
}

const HEAD = 6;

/** A recording as the server keeps it: [u32 ms since the start][u16 n][n bytes of Opus], again and again */
export function parseRecording(file: ArrayBuffer): Packet[] {
    const view = new DataView(file);
    const packets: Packet[] = [];
    for (let o = 0; o + HEAD <= file.byteLength;) {
        const at = view.getUint32(o);
        const n = view.getUint16(o + 4);
        o += HEAD;
        if (o + n > file.byteLength) break;
        if (n) packets.push({ at, data: new Uint8Array(file, o, n) });
        o += n;
    }
    return packets;
}
