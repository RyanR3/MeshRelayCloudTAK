// What the alert, the list and the buttons show of emergencies
import { computed, nextTick } from 'vue';
import { emergencyKey, isOpen } from './emergencies.ts';
import type { Emergency } from './emergencies.ts';
import { map, talkWindow } from './host.ts';
import { agencyName, notify, state } from './session.ts';
import { clockTime } from './texts.ts';
import { unitKey } from './units-map.ts';
import type { Unit } from './protocol.ts';

/** Oldest first, so that cards do not move under the pointer */
export const openEmergencies = computed(() => state.emergencies
    .filter(isOpen)
    .toSorted((a, b) => a.at - b.at || a.user.localeCompare(b.user)));

export const unitOf = (e: Emergency) => (e.tak ? undefined : state.units.find((u) => unitKey(u as Unit) === emergencyKey(e)));

export const emergencyAgency = (e: Emergency) => e.fromAgency || agencyName(e.agency);

export const raisedAt = (e: Emergency) => clockTime(e.at);

/** The unit where it is now, or else where the emergency was raised */
export function placeOf(e: Emergency): { lat: number; lon: number; live: boolean } | undefined {
    const raised = e.lat !== undefined && e.lon !== undefined ? { lat: e.lat, lon: e.lon, live: false } : undefined;
    if (e.tak && raised) return raised;
    const live = e.tak
        ? state.takUnits.find((t) => t.agency === e.agency && `${t.callsign} (TAK)` === e.user)
        : unitOf(e)?.location;
    return live ? { lat: live.lat, lon: live.lon, live: true } : raised;
}

/** `coveredTo`: how far down the page the alert reaches */
export function locate(e: Emergency, coveredTo = 0): void {
    const place = placeOf(e);
    if (!place) return notify(`${e.user} has not shared a position.`);
    // Under the alert there is no room for the popup
    map.show(place.lat, place.lon, { key: coveredTo ? '' : emergencyKey(e), zoom: place.live ? 15 : 16, coveredTo });
}

export async function showEmergencies(): Promise<void> {
    talkWindow.open();
    await nextTick();
    document.querySelector('.mr-emergencies')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
