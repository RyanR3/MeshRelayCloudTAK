// Words used in more than one place, as MeshRelay Command has them.
import type { Status } from './session.ts';
import { state } from './session.ts';
import type { Unit } from './protocol.ts';

export const statusTexts: Record<Status, { text: string; look: string }> = {
    'off': { text: 'Off duty', look: 'idle' },
    'connecting': { text: 'Connecting…', look: 'wait' },
    'sign-in': { text: 'Not signed in', look: 'off' },
    'on': { text: 'Connected', look: 'on' },
    'lost': { text: 'Disconnected', look: 'off' },
    'superseded': { text: 'Opened in another tab', look: 'off' },
};

const AGENCY_COLORS = ['#3B82F6', '#22C55E', '#F59E0B', '#EC4899', '#14B8A6', '#58A6FF', '#F97316', '#84CC16', '#06B6D4', '#EAB308'];

export function agencyColor(id: string): string {
    return AGENCY_COLORS[Math.max(0, state.agencies.findIndex((a) => a.id === id)) % AGENCY_COLORS.length];
}

const STATUS_COLORS = ['#8B949E', '#22C55E', '#F59E0B', '#3B82F6', '#58A6FF', '#EF4444'];
export const statusColor = (code: number) => STATUS_COLORS[code] ?? STATUS_COLORS[0];

/** "Jane Smith (jsmith), Example Fire" */
export function assignedText(u: Unit): string {
    const p = u.assigned;
    if (!p) return '';
    return (p.name && p.name !== p.username ? `${p.name} (${p.username})` : p.username) + (p.agency ? `, ${p.agency}` : '');
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

export const clockTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

export function duration(ms: number): string {
    const s = Math.max(1, Math.round(ms / 1000));
    return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function ago(at: string | number): string {
    const s = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 1000));
    if (s < 60) return `${s}s ago`;
    return s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
}
