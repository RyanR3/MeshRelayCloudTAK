// MeshRelay push to talk inside CloudTAK: listen to channels, talk on one, or
// talk to one unit, with the signed-in user's own MeshRelay session.
import { h, render } from 'vue';
import type { App } from 'vue';
import type { PluginAPI, PluginInstance } from '../../plugin.ts';
import { useAppStore } from '../../src/stores/app.ts';
import { useFloatStore } from '../../src/stores/float.ts';
import MeshRelayIcon from './components/MeshRelayIcon.vue';
import MeshRelayPanel from './components/MeshRelayPanel.vue';
import TalkPane from './components/TalkPane.vue';
import { forgetAll, onAir, onDuty } from './lib/session.ts';
import { stopWaiting } from './lib/signin.ts';
import { bodycamWindow, logWindow, map, talkWindow } from './lib/host.ts';
import BodycamPane from './components/BodycamPane.vue';
import BodycamTools from './components/BodycamTools.vue';
import RadioLog from './components/RadioLog.vue';
import RadioLogTools from './components/RadioLogTools.vue';
import { followBodycams } from './lib/bodycam.ts';
import { unreadCount } from './lib/messages.ts';
import { plural } from './lib/texts.ts';
import { savedBox } from './lib/window-box.ts';
import EmergencyAlert from './components/EmergencyAlert.vue';
import { MeshRelayContacts } from './lib/contacts.ts';
import { openEmergencies } from './lib/emergency-view.ts';
import { UnitsOnMap } from './lib/units-map.ts';
import './style.css';

const MENU_KEY = 'plugin-meshrelay';
const CONTROL_KEY = 'plugin-meshrelay-talk';
const PANE_ID = 'plugin-meshrelay-talk';
const BODYCAM_PANE_ID = 'plugin-meshrelay-bodycam';
const BODYCAM_SIZE = { width: 480, height: 420 };
const LOG_PANE_ID = 'plugin-meshrelay-log';
const LOG_SIZE = { width: 620, height: 300 };
const TALK_WIDTH = 400;
const EDGE = 16;
const ROUTE_NAME = 'home-menu-meshrelay';

/** Where CloudTAK's menu begins */
const freeUntil = () => document.querySelector('.cloudtak-main-menu')?.getBoundingClientRect().left ?? window.innerWidth;

export default class MeshRelayPlugin implements PluginInstance {
    api: PluginAPI;
    units?: UnitsOnMap;
    contacts?: MeshRelayContacts;
    alert?: HTMLElement;
    leaveBodycams?: () => void;

    constructor(api: PluginAPI) {
        this.api = api;
    }

    static async install(app: App, api: PluginAPI): Promise<MeshRelayPlugin> {
        void app;
        api.routes.add(
            { path: 'meshrelay', name: ROUTE_NAME, component: MeshRelayPanel },
            'home-menu'
        );
        MeshRelayContacts.addRoute(api);
        return new MeshRelayPlugin(api);
    }

    async enable(): Promise<void> {
        talkWindow.open = () => {
            if (this.api.float.has(PANE_ID)) return;
            this.api.float.add({ uid: PANE_ID, name: 'MeshRelay', component: TalkPane, width: TALK_WIDTH, height: Math.min(840, window.innerHeight - 100), ...savedBox('talk') });
        };
        this.units?.stop();
        this.units = new UnitsOnMap(this.api);
        map.show = (lat, lon, { key = '', zoom = 15, coveredTo = 0 } = {}) => {
            const box = this.api.map.getContainer().getBoundingClientRect();
            const covered = coveredTo - box.top;
            this.api.map.easeTo({
                center: [lon, lat],
                zoom: Math.max(this.api.map.getZoom(), zoom),
                offset: [0, covered > 0 && covered < box.height - 40 ? covered / 2 : 0],
            });
            this.units?.openPopup(key);
        };
        map.fitAll = () => this.units?.fitAll();
        map.closePopup = () => this.units?.closePopup();
        this.contacts?.stop();
        this.contacts = new MeshRelayContacts(this.api);

        // Over everything, wherever the person is in CloudTAK
        if (!this.alert) {
            this.alert = document.body.appendChild(document.createElement('div'));
            render(h(EmergencyAlert), this.alert);
        }
        talkWindow.close = () => this.api.float.remove(PANE_ID);

        bodycamWindow.isOpen = () => this.api.float.has(BODYCAM_PANE_ID);
        bodycamWindow.close = () => this.api.float.remove(BODYCAM_PANE_ID);
        bodycamWindow.coversAll = () => useAppStore(this.api.pinia).isMobileDetected;
        bodycamWindow.open = (title) => {
            const pane = useFloatStore(this.api.pinia).panes.get(BODYCAM_PANE_ID);
            if (pane) {
                pane.name = title;
                return;
            }
            // In the lower right corner, as on Command
            const right = freeUntil();
            this.api.float.add({
                uid: BODYCAM_PANE_ID,
                name: title,
                component: BodycamPane,
                actions: BodycamTools,
                ...BODYCAM_SIZE,
                x: Math.max(EDGE, right - BODYCAM_SIZE.width - EDGE),
                y: Math.max(EDGE, window.innerHeight - BODYCAM_SIZE.height - EDGE),
                ...savedBox('bodycam'),
            });
        };
        this.leaveBodycams?.();
        this.leaveBodycams = followBodycams();

        logWindow.close = () => this.api.float.remove(LOG_PANE_ID);
        logWindow.open = () => {
            if (this.api.float.has(LOG_PANE_ID)) return;
            // At the bottom of the map as on Command, right of the talk window
            const left = 56 + TALK_WIDTH + EDGE;
            this.api.float.add({
                uid: LOG_PANE_ID,
                name: 'Radio Log',
                component: RadioLog,
                actions: RadioLogTools,
                x: left,
                y: Math.max(EDGE, window.innerHeight - LOG_SIZE.height - EDGE),
                width: Math.max(400, Math.min(LOG_SIZE.width, freeUntil() - left - EDGE)),
                height: LOG_SIZE.height,
                ...savedBox('log'),
            });
        };

        this.api.menu.add({
            key: MENU_KEY,
            label: 'MeshRelay',
            route: ROUTE_NAME,
            tooltip: 'MeshRelay',
            description: 'Listen and talk on MeshRelay channels',
            icon: MeshRelayIcon,
            badge: () => String(openEmergencies.value.length || unreadCount.value || '') || undefined,
        });
        this.api.controls.add({
            key: CONTROL_KEY,
            icon: MeshRelayIcon,
            title: () => (onAir.value ? 'MeshRelay: on air' : 'MeshRelay talk window'),
            color: () => (onAir.value ? '#FF2D2D' : undefined),
            visible: onDuty,
            badge: () => {
                if (openEmergencies.value.length) return { label: 'Emergency active', text: String(openEmergencies.value.length) };
                if (unreadCount.value) return { label: plural(unreadCount.value, 'new message'), text: String(unreadCount.value), color: '#1F6FEB' };
                return undefined;
            },
            onClick: () => talkWindow.open(),
        });
    }

    // CloudTAK also calls this once at start-up, before enable()
    async disable(): Promise<void> {
        stopWaiting();
        forgetAll();
        this.leaveBodycams?.();
        this.leaveBodycams = undefined;
        this.units?.stop();
        this.units = undefined;
        this.contacts?.stop();
        this.contacts = undefined;
        if (this.alert) {
            render(null, this.alert);
            this.alert.remove();
            this.alert = undefined;
        }
        talkWindow.close();
        logWindow.close();
        this.api.menu.remove(MENU_KEY);
        this.api.controls.remove(CONTROL_KEY);
    }
}
