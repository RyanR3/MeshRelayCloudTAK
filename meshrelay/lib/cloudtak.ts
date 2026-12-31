// What the plugin reads from CloudTAK beyond the plugin API. A plugin loaded
// at run time cannot import CloudTAK's own files, so this looks at what is
// there and does without what is not: nothing here throws, and nothing here
// changes CloudTAK.
import type { PluginAPI } from '../../../plugin.ts';
import type { MenuBadge } from '../../../plugin.ts';

type Stores = {
    'cloudtak-app'?: { isMobileDetected?: boolean };
    'float'?: { panes?: Map<string, { name?: string }> };
};

type MenuEntry = { key: string; route: string; badge?: MenuBadge };

const PHONE_SIZE = 576;

let api: PluginAPI | undefined;

export function connectCloudTAK(to: PluginAPI): void {
    api = to;
}

const stores = (): Stores => (api?.pinia.state.value ?? {}) as Stores;

/** CloudTAK's map store itself, for what is not part of its state */
function mapStore(): { _draw?: { mode?: string }; menu?: { menuItems?: { value?: MenuEntry[] } } } | undefined {
    try {
        return (api?.pinia as unknown as { _s?: Map<string, object> } | undefined)?._s?.get('cloudtak');
    } catch {
        return undefined;
    }
}

/** CloudTAK shows menus and windows over the whole screen */
export const isPhoneLayout = (): boolean => stores()['cloudtak-app']?.isMobileDetected ?? Math.min(window.innerWidth, window.innerHeight) <= PHONE_SIZE;

/** Clicks on the map belong to CloudTAK's drawing tool */
export const isDrawing = (): boolean => (mapStore()?._draw?.mode ?? 'static') !== 'static';

/** Gives an open window another title. False when that is not possible */
export function renameWindow(uid: string, name: string): boolean {
    const pane = stores().float?.panes?.get(uid);
    if (!pane) return false;
    pane.name = name;
    return true;
}

/** An entry of the main menu as it is now */
export function menuEntry(key: string): MenuEntry | undefined {
    const items = mapStore()?.menu?.menuItems?.value;
    return Array.isArray(items) ? items.find((item) => item.key === key) : undefined;
}

export function badgeText(badge: MenuBadge | undefined): string {
    const value = typeof badge === 'function' ? badge() : badge;
    return (typeof value === 'object' ? value.value : value) ?? '';
}

/**
 * CloudTAK's phone and desktop apps. Their pages do not come from the
 * CloudTAK server, so MeshRelay's sign-in cannot reach them
 */
export function isNativeApp(): boolean {
    try {
        const { Capacitor } = globalThis as { Capacitor?: { isNativePlatform?: () => boolean } };
        return Capacitor?.isNativePlatform?.() === true
            || '__TAURI_INTERNALS__' in globalThis
            || window.location.protocol === 'tauri:'
            || window.location.hostname === 'tauri.localhost';
    } catch {
        return false;
    }
}
