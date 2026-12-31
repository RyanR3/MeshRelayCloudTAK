// Which TAK markers CloudTAK shows itself, so that a unit that is on its map
// already does not get a second dot. In doubt the answer is no: twice on the
// map is a flaw, not on the map at all would be a danger.
import { shallowRef } from 'vue';
import type { PluginAPI } from '../../../plugin.ts';

/** CloudTAK's map source with all markers that belong to no mission */
const MARKERS_SOURCE = '-1';
const ANSWER_MS = 1000;

type Entry = { present?: boolean; broken?: boolean; stop: () => void };

export class MarkerWatch {
    private readonly api: PluginAPI;
    private readonly entries = new Map<string, Entry>();
    /** Goes up when an answer changes */
    readonly changes = shallowRef(0);

    constructor(api: PluginAPI) {
        this.api = api;
    }

    /** Follows these UIDs and no others */
    follow(uids: Set<string>): void {
        for (const [uid, entry] of this.entries) {
            if (uids.has(uid)) continue;
            this.entries.delete(uid);
            entry.stop();
        }
        for (const uid of uids) {
            const entry = this.entries.get(uid);
            if (!entry || entry.broken) this.add(uid, entry?.present);
        }
    }

    stop(): void {
        this.follow(new Set());
    }

    /** Undefined for the moment it takes to find out */
    has(uid: string): boolean | undefined {
        const entry = this.entries.get(uid);
        return entry ? entry.present : false;
    }

    private add(uid: string, present?: boolean): void {
        const entry: Entry = { present, stop: () => {} };
        this.entries.set(uid, entry);
        const answer = (now: boolean) => {
            if (this.entries.get(uid) !== entry || entry.present === now) return;
            entry.present = now;
            this.changes.value++;
        };
        const timer = setTimeout(() => { if (entry.present === undefined) answer(false); }, ANSWER_MS);
        entry.stop = () => clearTimeout(timer);
        try {
            const following = this.api.feature.streamOne(uid).subscribe({
                next: (feature) => answer(!!feature),
                error: () => {
                    // CloudTAK closes its database at times: keep the answer, and ask again with the next update
                    entry.broken = true;
                },
            });
            entry.stop = () => {
                clearTimeout(timer);
                following.unsubscribe();
            };
        } catch {
            entry.broken = true;
        }
    }
}

/** The markers the person switched off, or undefined when CloudTAK's whole marker layer is off */
export function hiddenMarkers(api: PluginAPI): Set<string> | undefined {
    try {
        const layers = api.map.getLayersOrder().filter((id) => api.map.getLayer(id)?.source === MARKERS_SOURCE
            && api.map.getLayoutProperty(id, 'visibility') !== 'none');
        if (!layers.length) return undefined;
        return new Set(layers.flatMap((id) => excludedIds(api.map.getFilter(id))));
    } catch {
        return undefined;
    }
}

/** CloudTAK hides single markers with ['!', ['any', …, ['in', ['get', 'id'], ['literal', ids]]]] in every layer's filter */
function excludedIds(filter: unknown): string[] {
    if (!Array.isArray(filter)) return [];
    if (filter[0] === 'all') return filter.slice(1).flatMap(excludedIds);
    if (filter[0] !== '!' || !Array.isArray(filter[1]) || filter[1][0] !== 'any') return [];
    return filter[1].slice(1).flatMap((clause: unknown) => {
        if (!Array.isArray(clause) || clause[0] !== 'in' || String(clause[1]) !== 'get,id') return [];
        const list: unknown = clause[2];
        return Array.isArray(list) && list[0] === 'literal' && Array.isArray(list[1]) ? list[1].map(String) : [];
    });
}
