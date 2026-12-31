// Going to a unit from its name in a list
import { nextTick } from 'vue';
import { map, talkWindow } from './host.ts';
import { draft } from './messages.ts';
import type { Recipient } from './messages.ts';
import { notify, state } from './session.ts';

/** `user` as in emergencies and the log, where "Hawk (TAK)" is a TAK user */
export function showUnit(agency: string, user: string): void {
    const tak = user.endsWith(' (TAK)') ? state.takUnits.find((t) => t.agency === agency && `${t.callsign} (TAK)` === user) : undefined;
    if (tak) return map.show(tak.lat, tak.lon);
    const unit = state.units.find((u) => u.agency_id === agency && u.username === user);
    if (unit?.location) map.show(unit.location.lat, unit.location.lon, { key: `${agency}|${user}` });
    else if (unit) notify(`${user} has not shared a position.`);
}

export async function writeTo(recipient: Recipient): Promise<void> {
    draft.to = recipient;
    talkWindow.open();
    await nextTick();
    draft.picked++;
}
