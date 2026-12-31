/* global AudioWorkletProcessor, registerProcessor, sampleRate */
// Runs on the browser's audio thread.

const PREBUFFER = sampleRate * 0.08; // queued before a talker starts
const LATEST_START = sampleRate * 0.16; // start anyway: the transmission was very short
const MAX_QUEUE = sampleRate * 0.6; // beyond this the oldest is dropped

/** Mixes one queue per talker */
registerProcessor('meshrelay-player', class extends AudioWorkletProcessor {
    constructor() {
        super();
        this.talkers = new Map();
        this.port.onmessage = ({ data: { id, samples } }) => {
            let t = this.talkers.get(id);
            if (!t) {
                t = { parts: [], offset: 0, queued: 0, waited: 0, started: false };
                this.talkers.set(id, t);
            }
            t.parts.push(samples);
            t.queued += samples.length;
            while (t.queued > MAX_QUEUE && t.parts.length > 1) {
                t.queued -= t.parts.shift().length - t.offset;
                t.offset = 0;
            }
        };
    }

    process(inputs, outputs) {
        const out = outputs[0][0];
        out.fill(0);
        for (const [id, t] of this.talkers) {
            if (!t.started) {
                t.waited += out.length;
                if (t.queued < PREBUFFER && t.waited < LATEST_START) continue;
                t.started = true;
            }
            for (let i = 0; i < out.length && t.parts.length;) {
                const part = t.parts[0];
                const n = Math.min(out.length - i, part.length - t.offset);
                for (let k = 0; k < n; k++) out[i + k] += part[t.offset + k];
                i += n;
                t.offset += n;
                t.queued -= n;
                if (t.offset >= part.length) {
                    t.parts.shift();
                    t.offset = 0;
                }
            }
            if (!t.parts.length) this.talkers.delete(id); // ran dry: fill up again first
        }
        for (let k = 0; k < out.length; k++) out[k] = Math.max(-1, Math.min(1, out[k]));
        return true;
    }
});

/** Hands the microphone's samples to the page */
registerProcessor('meshrelay-capture', class extends AudioWorkletProcessor {
    process(inputs) {
        const samples = inputs[0][0];
        if (samples?.length) this.port.postMessage(samples.slice());
        return true;
    }
});
