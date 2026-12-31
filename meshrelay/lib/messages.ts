// Text messages between dispatch and units, as on the Command page. The server
// keeps them and sends the last ones on every connection; here they are in
// memory only.
import { computed, reactive, readonly } from 'vue';

const MAX_MESSAGES = 300;

/** A message as the server tells it */
export type Message = {
    id: string;
    /** ms */
    at: number;
    agency: string;
    /** `in`: from a unit. `out`: from a console, this one too */
    dir: 'in' | 'out';
    from: string;
    to: string;
    text: string;
    /** A console has shown it */
    read?: boolean;
    /** The TAK user on the other end */
    tak_uid?: string;
    /** `master`: that user is on the master TAK server */
    tak_source?: string;
    /** Units it reached at once, will reach when they are back, and will not reach */
    sent?: number;
    queued?: number;
    not_queued?: number;
    /** Why it did not go out */
    not_sent?: string;
};

/** Where a message goes, as the server wants it */
export type Address =
    | { to_channel: string }
    | { to_agency: string }
    | { unit: { agency: string; user: string } }
    | { tak: { agency: string; uid: string; callsign: string; source?: string } };
export type Recipient = { value: string; label: string; address: Address };

const store = reactive({ list: [] as Message[] });
export const messages = readonly(store);

/** What is being written: stays when the window is closed */
export const draft = reactive({
    text: '',
    to: undefined as Recipient | undefined,
    /** Goes up when someone was picked to write to */
    picked: 0,
});

export const isUnread = (m: Pick<Message, 'dir' | 'read'>) => m.dir === 'in' && !m.read;
export const unreadCount = computed(() => store.list.filter(isUnread).length);

export function replaceMessages(list: Message[]): void {
    store.list = list.slice(-MAX_MESSAGES);
}

export function addMessage(m: Message): void {
    store.list.push(m);
    if (store.list.length > MAX_MESSAGES) store.list.shift();
}

export function markRead(id: string): void {
    const m = store.list.find((other) => other.id === id);
    if (m) m.read = true;
}

/** Marks all as read here; answers which ones that were */
export function readAll(): string[] {
    const unread = store.list.filter(isUnread);
    for (const m of unread) m.read = true;
    return unread.map((m) => m.id);
}

export function forgetMessages(): void {
    store.list = [];
    Object.assign(draft, { text: '', to: undefined });
}

export const toUnit = (agency: string, user: string, label = user): Recipient => ({
    value: `unit|${agency}|${user}`, label, address: { unit: { agency, user } },
});

export const toTakUser = (agency: string, uid: string, callsign: string, source = ''): Recipient => {
    const master = source === 'master';
    return {
        value: `${master ? 'takm' : 'tak'}|${agency}|${uid}`,
        label: `${callsign || 'TAK user'} (${master ? 'TAK, master' : 'TAK'})`,
        address: { tak: { agency, uid, callsign: callsign.slice(0, 64), ...(master ? { source } : {}) } },
    };
};
