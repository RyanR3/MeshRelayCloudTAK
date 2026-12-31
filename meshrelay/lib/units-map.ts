// MeshRelay units as dots on CloudTAK's map, as on the Command page.
//
// They are MapLibre markers (page elements), as CloudTAK's own position puck
// is, not a map source with layers: a change of basemap or layer order cannot
// lose or cover them, they never mix with CloudTAK's own features, and they
// look like Command's. They exist in this page only: nothing is written to
// CloudTAK's database or sent to the TAK server.
import { effectScope, h, ref, render, shallowRef, watch, watchEffect } from 'vue';
import type { EffectScope } from 'vue';
import { LngLatBounds, Marker, Popup } from 'maplibre-gl';
import type { PluginAPI } from '../../../plugin.ts';
import { db } from '../../../src/database.ts';
import OverlayManager from '../../../src/base/overlay.ts';
import { useMapStore } from '../../../src/stores/map.ts';
import { FeatureVisibility, GENERAL_SOURCE_ID } from '../../../src/stores/modules/feature-visibility.ts';
import { DrawToolMode } from '../../../src/stores/modules/draw.ts';
import BodycamIcon from '../components/BodycamIcon.vue';
import UnitPopup from '../components/UnitPopup.vue';
import { openBodycam } from './bodycam.ts';
import { emergencyKey } from './emergencies.ts';
import { state } from './session.ts';
import { load, save } from './server.ts';
import { agencyColor } from './texts.ts';
import type { Unit } from './protocol.ts';

const SHOW_KEY = 'meshrelay-units-on-map';
const STALE_MS = 5 * 60000;

/** The person's choice, remembered */
export const showOnMap = ref(load(SHOW_KEY) !== 'false');
watch(showOnMap, (on) => save(SHOW_KEY, String(on)));

export const unitKey = (u: Unit) => `${u.agency_id}|${u.username}`;

export const hasPosition = (u: Unit) => !!u.location
    && Math.abs(u.location.lat) <= 90 && Math.abs(u.location.lon) <= 180;

/** Always gets its dot, also when dots are off or CloudTAK has a marker for it */
const inEmergency = (u: Unit) => state.emergencies.some((e) => e.active && emergencyKey(e) === unitKey(u));

type Dot = { marker: Marker; dot: HTMLElement; label: HTMLElement; cam: HTMLElement };

export class UnitsOnMap {
    private readonly api: PluginAPI;
    private readonly scope: EffectScope = effectScope(true);
    private readonly dots = new Map<string, Dot>();
    private readonly shown = shallowRef<Unit[]>([]);
    private checks = 0;
    /** UIDs of units that CloudTAK shows itself */
    private taken = new Set<string>();

    constructor(api: PluginAPI) {
        this.api = api;
        this.scope.run(() => {
            watch(
                () => (state.status === 'on' ? state.units.filter((u) => hasPosition(u as Unit) && (showOnMap.value || inEmergency(u as Unit))) : []),
                (units) => void this.choose(units as Unit[]),
                { immediate: true }
            );
            watchEffect(() => this.draw());
        });
    }

    stop(): void {
        this.checks++;
        this.scope.stop();
        for (const key of [...this.dots.keys()]) this.remove(key);
    }

    openPopup(key: string): void {
        const popup = this.dots.get(key)?.marker.getPopup();
        if (popup && !popup.isOpen()) this.dots.get(key)?.marker.togglePopup();
    }

    closePopup(): void {
        for (const { marker } of this.dots.values()) marker.getPopup()?.remove();
    }

    fitAll(): void {
        const bounds = new LngLatBounds();
        for (const u of state.units.filter((unit) => hasPosition(unit as Unit))) {
            if (u.location) bounds.extend([u.location.lon, u.location.lat]);
        }
        if (!bounds.isEmpty()) this.api.map.fitBounds(bounds, { padding: 80, maxZoom: 15 });
    }

    /** Leaves out units CloudTAK already shows as a TAK marker, so nobody is on the map twice */
    private async choose(units: Unit[]): Promise<void> {
        const check = ++this.checks;
        const uids = units.flatMap((u) => [u.tak?.uid, u.map_uid]).filter((uid) => uid !== undefined && uid !== '');
        let taken = new Set<string>();
        const layer = OverlayManager.loaded.find((overlay) => String(overlay.id) === GENERAL_SOURCE_ID);
        if (uids.length && layer?.visible) {
            try {
                for (const feature of await db.feature.bulkGet(uids as string[])) {
                    if (feature && !FeatureVisibility.isFeatureHidden(feature.id)) taken.add(feature.id);
                }
            } catch {
                taken = this.taken; // CloudTAK closes its database at times; the next update asks again
            }
        }
        if (check !== this.checks) return;
        this.taken = taken;
        this.shown.value = units.filter((u) => inEmergency(u) || !taken.has(u.tak?.uid ?? '') && !taken.has(u.map_uid ?? ''));
    }

    private draw(): void {
        const units = this.shown.value;
        const keys = new Set(units.map(unitKey));
        for (const key of [...this.dots.keys()]) if (!keys.has(key)) this.remove(key);
        if (!units.length) return;

        // While CloudTAK's drawing tool is in use, clicks belong to it
        const mode = useMapStore(this.api.pinia)._draw?.mode ?? DrawToolMode.STATIC;
        const drawing = mode !== DrawToolMode.STATIC;
        for (const u of units) {
            if (!u.location) continue;
            const { marker, dot, label, cam } = this.dots.get(unitKey(u)) ?? this.add(u);
            const at = marker.getLngLat();
            if (at.lng !== u.location.lon || at.lat !== u.location.lat) marker.setLngLat([u.location.lon, u.location.lat]);

            const talking = state.talks.some((t) => t.agency === u.agency_id && t.user === u.username);
            const emergency = inEmergency(u);
            const el = marker.getElement();
            el.classList.toggle('stale', Date.now() - Date.parse(u.location.at) > STALE_MS);
            el.classList.toggle('talking', talking);
            el.classList.toggle('emergency', emergency);
            el.style.zIndex = emergency ? '2' : talking ? '1' : '';
            el.style.pointerEvents = drawing ? 'none' : '';
            dot.style.background = agencyColor(u.agency_id);
            label.textContent = u.username;
            cam.hidden = !u.bodycam;
            cam.classList.toggle('dim', u.bodycam === 'reconnecting');
            cam.title = `Body cam ${u.bodycam === 'reconnecting' ? 'reconnecting' : 'on'}: click to watch`;
        }
    }

    private add(u: Unit): Dot {
        const key = unitKey(u);
        const el = document.createElement('div');
        el.className = 'meshrelay mr-marker';
        el.dataset.mapUnit = key;
        const dot = document.createElement('div');
        dot.className = 'mr-marker-dot';
        const label = document.createElement('div');
        label.className = 'mr-marker-label';
        const cam = document.createElement('div');
        cam.className = 'mr-marker-cam';
        render(h(BodycamIcon), cam);
        cam.addEventListener('click', (e) => {
            e.stopPropagation(); // neither the popup nor what is on the map below
            openBodycam({ agency: u.agency_id, user: u.username });
        });
        el.append(dot, label, cam);

        const card = document.createElement('div');
        const popup = new Popup({ className: 'meshrelay mr-popup', maxWidth: '260px', offset: 12, focusAfterOpen: false });
        popup.setDOMContent(card);
        popup.on('open', () => {
            render(h(UnitPopup, { agency: u.agency_id, user: u.username }), card);
            popup.setDOMContent(card); // places it again, now that it has its size
        });
        popup.on('close', () => render(null, card));

        const marker = new Marker({ element: el })
            .setLngLat([u.location?.lon ?? 0, u.location?.lat ?? 0])
            .setPopup(popup)
            .addTo(this.api.map);
        const made = { marker, dot, label, cam };
        this.dots.set(key, made);
        return made;
    }

    private remove(key: string): void {
        this.dots.get(key)?.marker.remove(); // and its popup
        this.dots.delete(key);
    }
}
