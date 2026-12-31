// Floating windows open where and as large as the person left them, after a
// reload too
import { onBeforeUnmount, onMounted } from 'vue';
import type { ShallowRef } from 'vue';
import { load, save } from './server.ts';

type Box = { x: number; y: number; width: number; height: number };

// CloudTAK's own limits for its floating windows
const MIN_WIDTH = 400;
const MIN_HEIGHT = 300;
const SETTLED_MS = 300;

const storageKey = (name: string) => `meshrelay-window-${name}`;

function isBox(value: unknown): value is Box {
    const box = value as Partial<Box> | null;
    return typeof box === 'object' && [box?.x, box?.y, box?.width, box?.height].every(Number.isFinite)
        && Number(box?.width) > 0 && Number(box?.height) > 0;
}

/** What was left, made to fit into the browser window as it is now */
export function savedBox(name: string): Box | undefined {
    let box: unknown;
    try {
        box = JSON.parse(load(storageKey(name)) || 'null');
    } catch {
        return undefined;
    }
    if (!isBox(box)) return undefined;
    const width = Math.max(MIN_WIDTH, Math.min(box.width, window.innerWidth));
    const height = Math.max(MIN_HEIGHT, Math.min(box.height, window.innerHeight));
    return {
        x: Math.max(0, Math.min(box.x, window.innerWidth - width)),
        y: Math.max(0, Math.min(box.y, window.innerHeight - height)),
        width,
        height,
    };
}

/**
 * Saves the box of the window around `content` once the person has moved or
 * resized it. CloudTAK and the browser both do that through its inline style.
 * CloudTAK's own record of the size leaves out the border, so a window opened
 * from it would get smaller each time. On phones there is no such window.
 */
export function rememberBox(content: Readonly<ShallowRef<HTMLElement | null>>, name: string): void {
    let pane: HTMLElement | null | undefined;
    let last = '';
    let timer: ReturnType<typeof setTimeout> | undefined;

    const store = () => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        save(storageKey(name), last);
    };
    const observer = new MutationObserver(() => {
        if (!pane) return;
        const { left, top, width, height } = pane.style;
        const box = { x: parseFloat(left), y: parseFloat(top), width: parseFloat(width), height: parseFloat(height) };
        if (!isBox(box)) return;
        const now = JSON.stringify(box);
        const opened = !last; // CloudTAK has just placed it: nobody's choice
        if (now === last) return;
        last = now;
        if (opened) return;
        clearTimeout(timer);
        timer = setTimeout(store, SETTLED_MS);
    });

    onMounted(() => {
        pane = content.value?.closest<HTMLElement>('.resizable-content');
        if (pane) observer.observe(pane, { attributes: true, attributeFilter: ['style'] });
        window.addEventListener('pagehide', store);
    });
    onBeforeUnmount(() => {
        observer.disconnect();
        window.removeEventListener('pagehide', store);
        store();
    });
}
