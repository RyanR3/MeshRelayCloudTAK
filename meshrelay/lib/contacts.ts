// MeshRelay units on CloudTAK's Contacts page.
//
// CloudTAK's own contacts are the TAK server's: a table in its database that
// also feeds sharing and chat. Nothing is put in there. While on duty the menu
// item leads to a page of ours instead, which shows CloudTAK's Contacts page
// as it is and the MeshRelay units below it. Replacing a menu item by its key
// is part of the plugin API, and removing ours brings CloudTAK's own back.
import { effectScope, watchEffect } from 'vue';
import type { EffectScope } from 'vue';
import { IconUsers } from '@tabler/icons-vue';
import type { PluginAPI } from '../../../plugin.ts';
import ContactManager from '../../../src/base/contact.ts';
import { useAppStore } from '../../../src/stores/app.ts';
import { countBadge } from '../../../src/stores/modules/menu.ts';
import ContactsPage from '../components/ContactsPage.vue';
import { state } from './session.ts';

const ITEM_KEY = 'contacts';
const ROUTE_NAME = 'home-menu-meshrelay-contacts';

export class MeshRelayContacts {
    private readonly api: PluginAPI;
    private readonly scope: EffectScope = effectScope(true);

    static addRoute(api: PluginAPI): void {
        api.routes.add({ path: 'meshrelay-contacts', name: ROUTE_NAME, component: ContactsPage }, 'home-menu');
    }

    constructor(api: PluginAPI) {
        this.api = api;
        const app = useAppStore(api.pinia);
        this.scope.run(() => watchEffect(() => {
            // On a phone CloudTAK's page is a sheet over everything, ours would be hidden behind it
            if (state.status === 'on' && !app.isMobileDetected) this.replace();
            else this.restore();
        }));
    }

    stop(): void {
        this.scope.stop();
        this.restore();
    }

    private replace(): void {
        const takContacts = countBadge(() => ContactManager.liveCount());
        this.api.menu.add({
            key: ITEM_KEY,
            label: 'Contacts',
            route: ROUTE_NAME,
            tooltip: 'Contacts',
            description: 'TAK contacts and MeshRelay units',
            icon: IconUsers,
            badge: () => {
                const tak = takContacts() ?? '0';
                const all = Number.parseInt(tak) + state.units.length;
                if (tak.endsWith('+') || all > 99) return '99+';
                return all ? String(all) : undefined;
            },
        });
    }

    private restore(): void {
        this.api.menu.remove(ITEM_KEY);
    }
}
