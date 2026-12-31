// The MeshRelay server's address, and who is signed in there.
import { ref } from 'vue';
import type { PluginAPI } from '../../../plugin.ts';
import { WHOAMI_PATH, SSO_START_PATH, PASSWORD_LOGIN_PATH } from './paths.ts';

const ADDRESS_KEY = 'meshrelay-address';
const SHARED_KEY = 'server';
const TIMEOUT_MS = 8000;

/** The first server that can work with CloudTAK */
const OLDEST = [4, 26, 0];
export const OLDEST_TEXT = `v${OLDEST.join('.')}`;

/** Set by a CloudTAK administrator for everyone, when there is one */
export const sharedAddress = ref('');
/** Nobody but a System Administrator may set it, and only for a plugin that is installed on the server */
export const maySetShared = ref(false);

/** What is in the address field */
export const address = ref(ownAddress() || suggestion());

export function defaultAddress(host: string): string {
    // An IP address, localhost or a single label has no sibling name to guess
    if (!host.includes('.') || /^[\d.]+$/.test(host) || host.includes(':')) return '';
    const labels = host.split('.');
    // example.org has no host label to replace, so put one in front
    return `https://${['meshrelay', ...(labels.length > 2 ? labels.slice(1) : labels)].join('.')}`;
}

function suggestion(): string {
    return sharedAddress.value || defaultAddress(window.location.hostname);
}

/** What this person typed instead of the suggestion. v1.0 stored the guess as well, which is no choice */
function ownAddress(): string {
    const saved = load(ADDRESS_KEY);
    return saved === defaultAddress(window.location.hostname) ? '' : saved;
}

/** Fetches the shared address. Without one, or without an answer, the guess stays */
export async function loadShared(api: PluginAPI, mayChange: () => boolean): Promise<void> {
    if (!api.plugin) return; // built into CloudTAK: there is no place for settings
    const before = address.value;
    try {
        maySetShared.value = (await api.profile.get('system_admin')) === true;
    } catch {
        maySetShared.value = false;
    }
    try {
        const value = await api.settings.get(SHARED_KEY);
        sharedAddress.value = typeof value === 'string' ? originOf(value) : '';
    } catch {
        return;
    }
    if (mayChange() && address.value === before && !ownAddress()) address.value = suggestion();
}

/** For everyone who has not typed another one. Throws when CloudTAK refuses */
export async function shareAddress(api: PluginAPI | undefined): Promise<void> {
    const origin = serverOrigin();
    await api?.settings.set(SHARED_KEY, origin);
    sharedAddress.value = origin;
    save(ADDRESS_KEY, '');
}

/** Browser storage that may be switched off */
export function load(key: string): string {
    try {
        return localStorage.getItem(key) ?? '';
    } catch {
        return '';
    }
}

export function save(key: string, value: string): void {
    try {
        localStorage.setItem(key, value);
    } catch {
        // storage is off: the choice is just not remembered
    }
}

/** Origin of the typed address; throws with a readable message when it is not usable */
export function serverOrigin(): string {
    const origin = originOf(address.value);
    address.value = origin;
    save(ADDRESS_KEY, origin === suggestion() ? '' : origin);
    return origin;
}

/** Only the origin: a name or password in the address is dropped */
function originOf(typed: string): string {
    let text = typed.trim();
    if (!text) throw new Error('Enter the MeshRelay address first.');
    if (!/^[a-z][a-z\d+.-]*:\/\//i.test(text)) text = `https://${text}`;

    let url: URL;
    try {
        url = new URL(text);
    } catch (err) {
        throw new Error('That address is not valid. Example: https://meshrelay.example.org', { cause: err });
    }
    if (url.protocol !== 'https:') throw new Error('The address must start with https://');
    return url.origin;
}

export const signInUrl = () => serverOrigin() + SSO_START_PATH;
export const passwordSignInUrl = () => serverOrigin() + PASSWORD_LOGIN_PATH;

/** `v4.26.0`, `4.27.1-rc1`. A version that says nothing is taken as new enough */
export function isTooOld(version: string): boolean {
    const parts = /^v?(\d+)\.(\d+)(?:\.(\d+))?/.exec(version.trim())?.slice(1).map((part) => Number(part ?? 0));
    if (!parts) return false;
    const at = parts.findIndex((part, i) => part !== OLDEST[i]);
    return at >= 0 && parts[at] < OLDEST[at];
}

export type Me = { username: string; agency: string; role: string; version: string };

/** For an admin, the agency too: one who switched elsewhere must not end up in the other */
export function consoleQuery(values: Record<string, string>, me: Me | undefined): URLSearchParams {
    const query = new URLSearchParams(values);
    if (me?.role === 'agency_admin' && me.agency) query.set('session_agency', me.agency);
    return query;
}

export type Identity =
    | { kind: 'ok'; me: Me }
    | { kind: 'not-allowed'; why: string }
    | { kind: 'signed-out' }
    /** The browser hid the answer: a sign-on redirect, a page not listed, or no network */
    | { kind: 'unreadable' }
    | { kind: 'error'; why: string };

export async function whoAmI(origin: string): Promise<Identity> {
    try {
        // No headers here: they would cause a preflight, which carries no cookies
        // and is refused by the sign-on proxy
        const res = await fetch(origin + WHOAMI_PATH, {
            credentials: 'include',
            mode: 'cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        if (res.status === 401) return { kind: 'signed-out' };
        if (res.status === 404) return { kind: 'error', why: `This MeshRelay server is too old for CloudTAK. Update it to ${OLDEST_TEXT} or later.` };
        if (res.status !== 200) return { kind: 'error', why: `MeshRelay answered HTTP ${res.status}.` };

        const body = await res.json().catch(() => undefined) as Record<string, unknown> | null | undefined;
        if (!body || typeof body !== 'object') return { kind: 'error', why: 'MeshRelay gave an answer this page does not understand.' };
        if (body.signed_in !== true || !body.username) return { kind: 'signed-out' };
        if (body.console_allowed !== true) {
            return { kind: 'not-allowed', why: String(body.why || 'this account may not use the console') };
        }
        return {
            kind: 'ok',
            me: {
                username: String(body.username),
                agency: String(body.agency ?? ''),
                role: String(body.role ?? ''),
                version: String(body.version ?? ''),
            },
        };
    } catch (err) {
        if (err instanceof TypeError) return { kind: 'unreadable' };
        return { kind: 'error', why: 'MeshRelay did not answer.' };
    }
}
