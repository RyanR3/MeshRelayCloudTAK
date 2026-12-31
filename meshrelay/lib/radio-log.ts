// The radio log, as on the Command page: what was heard of since this page was
// loaded, newest first. It is kept in memory only, never in browser storage.
import { shallowRef } from 'vue';
import type { Packet } from './opus.ts';

const MAX_ENTRIES = 300;
const KEEP_SOUND = 40; // of the newest entries
const MAX_PACKETS = 6000; // two minutes
const SAME_START_MS = 3000;
const SHOW_EVERY_MS = 200;

/** Stands for all talkgroups of an agency */
export const ALL_CALL = -100;

export type LogEntry = {
    id: number;
    agency: string;
    channel: number;
    user: string;
    /** ms */
    start: number;
    end: number;
    /** Heard here, not only told of */
    heard: boolean;
    /** Still talking */
    live: boolean;
    /** What was heard, as it came. The times are the page's */
    sound: Packet[];
    emergency?: 'raised' | 'cleared';
    /** A change of status, in words */
    note?: string;
    recording?: string;
    transcribing?: boolean;
    transcript?: string;
};
type Subject = Pick<LogEntry, 'agency' | 'channel' | 'user'>;
export type Recording = Subject & { id: string; start: number; transcribing?: boolean };

let entries: LogEntry[] = [];
let nextId = 1;
let timer: ReturnType<typeof setTimeout> | undefined;

/** The entries are changed in place; the list is a new one whenever any of them did */
export const radioLog = shallowRef<readonly LogEntry[]>([]);
export const heardOnly = shallowRef(false);

/** Sound comes 50 times a second: that must not redraw the table each time */
function changed(): void {
    timer ??= setTimeout(() => {
        timer = undefined;
        radioLog.value = [...entries];
    }, SHOW_EVERY_MS);
}

function add(subject: Subject, start: number, more: Partial<LogEntry> = {}): LogEntry {
    const { agency, channel, user } = subject;
    const entry: LogEntry = { id: nextId++, agency, channel, user, start, end: start, heard: false, live: false, sound: [], ...more };
    entries.unshift(entry);
    entries.length = Math.min(entries.length, MAX_ENTRIES);
    if (entries.length > KEEP_SOUND) entries[KEEP_SOUND].sound = [];
    changed();
    return entry;
}

export const logTalk = (subject: Subject) => add(subject, Date.now(), { live: true });

/** They are still talking */
export function talkGoesOn(entry: LogEntry, heard: boolean): void {
    entry.end = Date.now();
    entry.heard ||= heard;
    changed();
}

export function talkEnded(entry: LogEntry): void {
    entry.live = false;
    changed();
}

export function keepSound(entry: LogEntry, opus: Uint8Array<ArrayBuffer>): void {
    if (entry.sound.length < MAX_PACKETS) entry.sound.push({ data: opus, at: performance.now() });
}

export function logEmergency(subject: Subject, active: boolean, at: number): void {
    const emergency = active ? 'raised' : 'cleared';
    // Told again after going off duty and on: it is in the log already
    if (entries.some((e) => e.emergency === emergency && e.start === at && e.agency === subject.agency && e.user === subject.user)) return;
    add(subject, at, { emergency });
}

export const logStatus = (subject: Subject, note: string) => { add(subject, Date.now(), { note }); };

export function logRecording(r: Recording): void {
    const entry = entries.find((e) => !e.recording && !e.emergency && !e.note && e.agency === r.agency && e.user === r.user
        && (e.channel === r.channel || e.channel === ALL_CALL) && Math.abs(e.start - r.start) < SAME_START_MS);
    if (!entry) return;
    entry.recording = r.id;
    entry.transcribing = !!r.transcribing;
    changed();
}

export function logTranscript(id: string, text: string): void {
    const entry = entries.find((e) => e.recording === id);
    if (!entry) return;
    entry.transcript = text;
    entry.transcribing = false;
    changed();
}

export function clearLog(): void {
    entries = [];
    clearTimeout(timer);
    timer = undefined;
    radioLog.value = [];
}

/** The same columns as Command's export */
export function logAsCsv(names: { agency: (id: string) => string; channel: (agency: string, channel: number) => string }): string {
    const lines = [['time', 'agency', 'channel', 'unit', 'seconds', 'note', 'transcript']];
    for (const e of entries.toReversed()) {
        lines.push([
            new Date(e.start).toISOString(), names.agency(e.agency), names.channel(e.agency, e.channel), e.user,
            e.emergency || e.note ? '' : String(Math.round((e.end - e.start) / 1000)),
            e.emergency ? (e.emergency === 'raised' ? 'EMERGENCY' : 'emergency cleared') : e.note ?? '',
            e.transcript ?? '',
        ]);
    }
    return lines.map(csvLine).join('\n');
}

export const csvLine = (texts: string[]) => texts.map(cell).join(',');

/** Other people chose the names: none may start a formula in a spreadsheet */
const cell = (text: string) => `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
