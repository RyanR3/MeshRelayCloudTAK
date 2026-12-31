// The server's recordings: the list of a day, playing and downloading them, as
// in the Recordings tab of the Command page. In memory only.
import { computed, reactive, readonly } from 'vue';
import { Resampler } from './audio.ts';
import { decodeOpus, OPUS_RATE, parseRecording } from './opus.ts';
import type { Packet } from './opus.ts';
import { RECORDINGS_PATH } from './paths.ts';
import { csvLine } from './radio-log.ts';
import type { LogEntry } from './radio-log.ts';
import { address, consoleQuery, whoAmI } from './server.ts';
import { agencyName, agencySuffix, channelName, checkSignIn, replay, state } from './session.ts';
import { download, wavFile, zipFile } from './zip.ts';
import type { ZipEntry } from './zip.ts';

export const MAX_ROWS = 500;
const TIMEOUT_MS = 20000;
const ASK_AGAIN_MS = 60000;
const MAX_DOWNLOAD_MS = 4 * 3600 * 1000;

const NOT_HERE = 'Recordings are not available on this server.';

export type Recording = {
    id: string;
    agency: string;
    channel: number;
    user: string;
    /** ms */
    start: number;
    duration_ms: number;
    text?: string;
    /** On a channel several agencies share */
    shared?: boolean;
    channel_name?: string;
    /** The talker's, when it is not this console's */
    agency_name?: string;
};

function today(): string {
    const now = new Date();
    return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

const store = reactive({
    tab: 'live' as 'live' | 'recordings',
    rows: [] as Recording[],
    selected: new Set<string>(),
    searching: false,
    /** This account's list was asked for */
    asked: false,
    /** In place of the list when it is empty */
    empty: '',
    problem: '',
    /** Progress of a download */
    preparing: '',
});
export const recordings = readonly(store);

export const filters = reactive({ date: today(), channel: '', unit: '', words: '' });

/** Servers, with their version, and whether they let this page have recordings */
const known = reactive(new Map<string, boolean>());
const serverKey = () => `${address.value} ${state.me?.version ?? ''}`;
/** Unknown until the first request */
export const available = computed(() => known.get(serverKey()));

/** Off duty, signed out or open elsewhere: nothing to list or play */
export const inUse = computed(() => ['on', 'connecting', 'lost'].includes(state.status));

/** Goes up when an answer on its way is not wanted any more */
let searches = 0;
/** Goes up when all of this belongs to somebody else */
let account = 0;
let askAgainAt = 0;

export function showTab(tab: 'live' | 'recordings'): void {
    store.tab = tab;
    store.problem = '';
}

// --- Asking ---------------------------------------------------------------------

/** Its message is for the person */
class Refusal extends Error {}

async function ask(path: string, query: Record<string, string>): Promise<Response> {
    if (available.value === false) throw new Refusal(NOT_HERE);
    const server = address.value;
    const key = serverKey();
    const params = consoleQuery(query, state.me).toString();
    let res: Response;
    try {
        // No headers: they would cause a preflight, which carries no cookies
        res = await fetch(`${server}${path}${params && `?${params}`}`, {
            credentials: 'include',
            mode: 'cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
    } catch (err) {
        // The browser says the same of a lost connection and of a server that
        // does not open this to us. In the second case who-am-I still answers.
        // It is remembered: the browser writes an error to its console each time
        if (err instanceof TypeError && known.get(key) === undefined && (await whoAmI(server)).kind === 'ok') {
            known.set(key, false);
            throw new Refusal(NOT_HERE, { cause: err });
        }
        throw new Refusal('MeshRelay did not answer.', { cause: err });
    }
    known.set(key, true);
    if (res.ok) return res;

    const body = await res.json().catch(() => undefined) as { error?: string; code?: string } | undefined;
    if (res.status === 401) {
        void checkSignIn();
        throw new Refusal('You are signed out of MeshRelay. Sign in again in the MeshRelay panel.');
    }
    if (res.status === 404) throw new Refusal('That recording is not on the server any more.');
    if (res.status === 409 && body?.code === 'agency_changed') throw new Refusal('Your MeshRelay session is on another agency now.');
    throw new Refusal(body?.error ? `MeshRelay refused: ${body.error}` : `MeshRelay answered HTTP ${res.status}.`);
}

const words = (err: unknown) => (err instanceof Refusal ? err.message : 'The recording could not be played.');

/** For the replay buttons of the live log */
export async function findOutIfAvailable(): Promise<void> {
    if (state.status !== 'on' || available.value !== undefined || Date.now() < askAgainAt) return;
    askAgainAt = Date.now() + ASK_AGAIN_MS;
    await ask(RECORDINGS_PATH, { date: today(), limit: '1' }).catch(() => {});
}

// --- The list ---------------------------------------------------------------------

export async function searchRecordings(): Promise<void> {
    if (!state.me) return;
    const mine = ++searches;
    const { date } = filters;
    const query: Record<string, string> = { date, limit: String(MAX_ROWS) };
    if (filters.channel) {
        [query.agency, query.channel] = filters.channel.split('|');
    }
    if (filters.unit.trim()) query.user = filters.unit.trim();
    if (filters.words.trim()) query.text = filters.words.trim();

    Object.assign(store, { asked: true, searching: true, problem: '' });
    let rows: Recording[] = [];
    let empty = `No recordings on ${date}${Object.keys(query).length > 2 ? ' matching that filter' : ''}.`;
    try {
        const answer = await (await ask(RECORDINGS_PATH, query)).json() as Recording[] | null;
        if (Array.isArray(answer)) rows = answer;
    } catch (err) {
        empty = err instanceof Refusal ? err.message : 'MeshRelay gave an answer this page does not understand.';
    }
    if (mine !== searches) return;
    Object.assign(store, { rows, empty, searching: false });
    store.selected.clear();
}

/** Speech was recognized after the list came */
export function recordingTranscript(id: string, text: string): void {
    const row = store.rows.find((r) => r.id === id);
    if (row) row.text = text;
}

/** Off duty, or somebody else is signed in now */
export function forgetRecordings(): void {
    searches++;
    account++;
    store.selected.clear();
    Object.assign(store, { rows: [], searching: false, asked: false, empty: '', problem: '', preparing: '' });
    Object.assign(filters, { date: today(), channel: '', unit: '', words: '' });
}

/** The row of the list can be another agency's, so the server says the channel's name */
const channelLabel = (r: Recording) => r.channel_name || (r.shared ? `Channel ${r.channel}` : channelName(r.agency, r.channel));
export const recordingChannel = (r: Recording) => channelLabel(r) + (r.shared ? '' : agencySuffix(r.agency));
export const recordingUser = (r: Recording) => (r.agency_name ? `${r.user} (${r.agency_name})` : r.user);

// --- Playing ------------------------------------------------------------------------

async function fetchPackets(id: string): Promise<Packet[]> {
    return parseRecording(await (await ask(`${RECORDINGS_PATH}/${encodeURIComponent(id)}/audio`, {})).arrayBuffer());
}

export const recordingKey = (id: string) => `rec:${id}`;

export async function playRecording(id: string): Promise<void> {
    store.problem = '';
    try {
        if (await replay(recordingKey(id), () => fetchPackets(id)) === 'nothing') store.problem = 'There is no sound in that recording.';
    } catch (err) {
        store.problem = words(err);
    }
}

/** From what was heard here, else from the server's recording. Empty: it cannot be played */
export function replayKey(e: LogEntry): string {
    if (!inUse.value) return '';
    if (e.sound.length) return `log:${e.id}`;
    return e.recording && available.value ? recordingKey(e.recording) : '';
}

export async function replayEntry(e: LogEntry): Promise<void> {
    if (!e.sound.length) return e.recording ? playRecording(e.recording) : undefined;
    store.problem = '';
    await replay(`log:${e.id}`, async () => e.sound.map(({ data, at }) => ({ data, at: at - e.sound[0].at })));
}

// --- Downloading ----------------------------------------------------------------------

export function select(id: string, on: boolean): void {
    if (on) store.selected.add(id);
    else store.selected.delete(id);
}

export function selectAll(on: boolean): void {
    for (const { id } of store.rows) select(id, on);
}

const forFileName = (text: string) => text.replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'x';

function timeStamp(ms: number): string {
    const d = new Date(ms);
    const two = (n: number) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
}

/** The selected ones as WAV files with transcripts.csv, in one zip */
export async function downloadSelected(): Promise<void> {
    const rows = store.rows.filter((r) => store.selected.has(r.id)).toSorted((a, b) => a.start - b.start);
    if (!rows.length || store.preparing) return;
    store.problem = '';
    if (rows.reduce((sum, r) => sum + r.duration_ms, 0) > MAX_DOWNLOAD_MS) {
        store.problem = 'That is more than 4 hours of audio. Select fewer recordings and download them in parts.';
        return;
    }

    const mine = account;
    const { date } = filters;
    const files: ZipEntry[] = [];
    const table = [csvLine(['time', 'agency', 'channel', 'unit', 'seconds', 'file', 'transcript'])];
    const names = new Set<string>();
    let failed = 0;
    for (const [i, r] of rows.entries()) {
        store.preparing = `Preparing ${i + 1}/${rows.length}…`;
        let name = `${timeStamp(r.start)}_${forFileName(channelLabel(r))}_${forFileName(r.user)}`;
        while (names.has(name)) name += '_';
        names.add(name);
        let file = '(could not be downloaded)';
        try {
            const { samples, rate } = await decodeOpus(await fetchPackets(r.id));
            files.push({ name: `${name}.wav`, data: wavFile(new Resampler(rate, OPUS_RATE).push(samples), OPUS_RATE) });
            file = `${name}.wav`;
        } catch {
            failed++;
        }
        if (mine !== account) return;
        table.push(csvLine([
            new Date(r.start).toISOString(), r.agency_name || agencyName(r.agency), channelLabel(r), r.user,
            (r.duration_ms / 1000).toFixed(1), file, r.text ?? '',
        ]));
    }
    // The mark tells spreadsheets that it is UTF-8
    files.push({ name: 'transcripts.csv', data: new TextEncoder().encode(`\uFEFF${table.join('\r\n')}`) });
    download(zipFile(files), `recordings-${date}.zip`);
    store.preparing = '';
    if (failed) store.problem = `${failed} of ${rows.length} could not be downloaded; they are listed in transcripts.csv.`;
}
