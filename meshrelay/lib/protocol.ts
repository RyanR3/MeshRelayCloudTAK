// What goes over the console socket. The server documents it in
// docs/CONSOLE_PROTOCOL.md; unknown types and fields are ignored.

import type { Message } from './messages.ts';
import type { Recording } from './radio-log.ts';

export type Agency = { id: string; name: string };

export type Channel = {
    agency: string;
    agency_name?: string;
    channel: number;
    name: string;
    kind: string;
    units?: number;
    listening?: number;
    listen_radio?: boolean;
    /** A radio or Zello bridge on this row is connected */
    online?: boolean;
    /** Absent on rows where talking is always allowed, and from older servers */
    can_talk?: boolean;
};

export type Unit = {
    agency_id: string;
    username: string;
    channel: number;
    /** Sign-in name, if it differs from the callsign */
    account?: string;
    location?: { lat: number; lon: number; at: string; battery?: number; acc?: number; speed?: number; heading?: number } | null;
    console?: boolean;
    guest?: boolean;
    /** May be talked to directly */
    direct?: boolean;
    status?: { code: number; name?: string } | null;
    tak?: { uid?: string; callsign?: string } | null;
    /** The dot MeshRelay itself puts on TAK maps for this unit */
    map_uid?: string;
    /** Its body cam's state, when it can be watched */
    bodycam?: string;
    /** Who has this handset */
    assigned?: { username: string; name?: string; agency?: string } | null;
};

/** Someone on the TAK server who is not signed in to MeshRelay: on the map, never by voice */
export type TakUnit = {
    uid: string;
    callsign: string;
    agency: string;
    lat: number;
    lon: number;
    at: string;
    stale?: boolean;
    battery?: number;
    group?: string;
    role?: string;
    source?: string;
};

/** Someone's emergency as the server tells it; sent again for one that is on already */
export type EmergencyMessage = {
    agency: string;
    user: string;
    /** -1 for an alert from TAK */
    channel: number;
    active?: boolean;
    /** When it was raised, ms */
    at?: number;
    lat?: number;
    lon?: number;
    /** From another agency, on a channel shared with it */
    foreign?: boolean;
    from_agency?: string;
    from_agency_name?: string;
    tak?: unknown;
    alert?: string;
};

export type ServerMessage =
    | { type: 'update'; data?: { clients?: Unit[] | null; agencies?: Agency[] | null; channels?: Channel[] | null; tak_units?: TakUnit[] | null } | null }
    | { type: 'talk'; agency: string; channel: number; user: string }
    | ({ type: 'emergency' } & EmergencyMessage)
    /** Answers to our own messages; older servers send neither */
    | { type: 'channel'; ok: boolean; agency: string; channel: number; allcall?: boolean; why?: string }
    | { type: 'monitor'; keys?: string[] | null }
    | { type: 'direct'; ok: boolean; agency: string; user: string; why?: string }
    | { type: 'direct_end'; agency: string; user: string; why?: string }
    | { type: 'direct_unplayable'; agency: string; user: string; why?: string }
    | { type: 'status'; agency: string; user: string; code: number; name?: string; by?: string }
    | { type: 'messages'; list?: Message[] | null }
    | ({ type: 'message' } & Message)
    | { type: 'message_read'; id: string }
    | ({ type: 'recording' } & Recording)
    | { type: 'transcript'; id: string; text?: string }
    /** `text`: the start of the message that was not sent */
    | { type: 'refused'; command?: string; reason?: string; text?: string }
    | { type: 'closed'; reason?: string };

export type Frame =
    | { type: 'audio'; channel: number; sender: string; agency: string; opus: Uint8Array<ArrayBuffer> }
    | { type: 'direct-audio'; sender: string; agency: string; opus: Uint8Array<ArrayBuffer> }
    | { type: 'granted'; channel: number; queue: number }
    | { type: 'denied'; channel: number; reason: number; queue: number; text: string }
    | { type: 'preempted'; channel: number; by: string };

export const DENY_NO_PERMISSION = 1;
export const DENY_QUEUE_FULL = 2;

/** Who cut us off when the server's own time limit did */
export const TX_LIMIT_BY = 'Transmit limit';

/** Heard by every console, talked on by none */
export const EMERGENCY_CHANNEL = 99;

/** One binary message, or undefined when it is unknown or damaged */
export function parseFrame(buf: ArrayBuffer): Frame | undefined {
    const view = new DataView(buf);
    let at = 1;
    const u8 = () => view.getUint8(at++);
    const u16 = () => { at += 2; return view.getUint16(at - 2); };
    const i32 = () => { at += 4; return view.getInt32(at - 4); };
    const text = () => {
        const length = u16();
        at += length;
        return new TextDecoder().decode(new Uint8Array(buf, at - length, length));
    };

    try {
        switch (view.getUint8(0)) {
            case 0xA0: {
                const frame = { type: 'audio' as const, channel: i32(), sender: text(), agency: text(), opus: new Uint8Array(buf, at) };
                return frame.opus.length ? frame : undefined;
            }
            case 0xA1: {
                const frame = { type: 'direct-audio' as const, sender: text(), agency: text(), opus: new Uint8Array(buf, at) };
                return frame.opus.length ? frame : undefined;
            }
            case 0x21: {
                const channel = i32();
                text(); // who was granted: us
                u16(); // seconds, not used by the server
                return { type: 'granted', channel, queue: u8() };
            }
            case 0x22:
                return { type: 'denied', channel: i32(), reason: u8(), queue: u8(), text: text() };
            case 0x23:
                return { type: 'preempted', channel: i32(), by: text() };
        }
    } catch {
        // shorter than it claims to be
    }
    return undefined;
}

export function microphoneFrame(opus: Uint8Array): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(1 + opus.length);
    out[0] = 0xB0;
    out.set(opus, 1);
    return out;
}

export const channelKey = (c: { agency: string; channel: number }) => `${c.agency}:${c.channel}`;

/** Every talkgroup of an agency at once */
export const allCallKey = (agency: string) => `${agency}:all`;

export const canTalk = (c: Channel) => c.channel !== EMERGENCY_CHANNEL && c.can_talk !== false;

/** Talking here keys something outside MeshRelay */
export const isBridge = (c: Channel) => c.kind === 'lmr' || c.kind === 'zello';

// The phone app's channel colours, with blue in place of its purple
const COLORS = ['#4CAF50', '#2196F3', '#FFC107', '#FF5722', '#58A6FF', '#00BCD4', '#E91E63', '#8BC34A', '#FF9800', '#3F51B5'];

export function channelColor(c: Channel): string {
    if (c.kind === 'emergency') return '#D63939';
    return COLORS[c.kind === 'talkgroup' ? Math.abs(c.channel) % COLORS.length : 0];
}
