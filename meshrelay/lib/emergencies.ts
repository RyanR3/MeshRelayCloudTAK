// What an emergency is to this console. The same rules as on the Command page
// (emergency-alert-logic in the server's web/dispatch.js).
import type { EmergencyMessage } from './protocol.ts';

const ALARM_REPEAT_MS = 4000;

export type Emergency = {
    agency: string;
    user: string;
    channel: number;
    tak: boolean;
    alert: string;
    /** Name of the unit's own agency, when it is another one's */
    fromAgency: string;
    active: boolean;
    acked: boolean;
    /** When it was raised, ms */
    at: number;
    lat?: number;
    lon?: number;
};

export const emergencyKey = (e: { agency: string; user: string }) => `${e.agency}|${e.user}`;

/** On, and nobody pressed Acknowledge here: alarm and banner */
export const isOpen = (e: Emergency) => e.active && !e.acked;

/**
 * One that is on already keeps its time and its acknowledgement when it is
 * told again; only a newly raised one is unacknowledged again.
 */
export function mergeEmergency(before: Emergency | undefined, m: EmergencyMessage): Emergency {
    const active = !!m.active;
    const goesOn = !!before?.active && active;
    const placed = typeof m.lat === 'number' && typeof m.lon === 'number';
    return {
        agency: m.agency,
        user: m.user,
        channel: m.channel,
        tak: !!m.tak,
        alert: m.alert ?? '',
        fromAgency: m.foreign ? m.from_agency_name || m.from_agency || '' : '',
        active,
        acked: active ? goesOn && !!before?.acked : !!before?.acked,
        at: goesOn && before ? before.at : m.at ?? Date.now(),
        lat: placed ? m.lat : before?.lat,
        lon: placed ? m.lon : before?.lon,
    };
}

export const alarmDue = (lastAt: number, now: number) => now - lastAt >= ALARM_REPEAT_MS;
