// Where the floating windows open and how large: as the person left them, after
// a reload too, but never under CloudTAK's callsign box
import { onBeforeUnmount, onMounted } from 'vue';
import type { ShallowRef } from 'vue';
import { load, save } from './server.ts';

type Box = { x: number; y: number; width: number; height: number };
export type WindowName = 'talk' | 'log' | 'bodycam';

// CloudTAK's own limits for its floating windows
const MIN_WIDTH = 400;
const MIN_HEIGHT = 300;
const SETTLED_MS = 300;

const EDGE = 16;
const GAP = 8; // between CloudTAK's own panels
const TALK_WIDTH = 400;

const rectOf = (selector: string) => document.querySelector(selector)?.getBoundingClientRect();

/** Where CloudTAK's menu begins */
const freeUntil = () => rectOf('.cloudtak-main-menu')?.left ?? window.innerWidth;

const standard: Record<WindowName, () => Box> = {
    // Beside the map's controls, as CloudTAK places its own windows
    talk: () => {
        const controls = rectOf('.cloudtak-left-controls');
        return {
            x: controls ? controls.right : 56,
            y: controls ? controls.top + GAP : 76,
            width: TALK_WIDTH,
            height: Math.min(840, window.innerHeight - 100),
        };
    },
    // At the bottom of the map as on Command, right of the talk window
    log: () => {
        const x = 56 + TALK_WIDTH + EDGE;
        const [width, height] = [Math.max(MIN_WIDTH, Math.min(620, freeUntil() - x - EDGE)), 300];
        return { x, y: Math.max(EDGE, window.innerHeight - height - EDGE), width, height };
    },
    // In the lower right corner, as on Command
    bodycam: () => {
        const [width, height] = [480, 420];
        return { x: Math.max(EDGE, freeUntil() - width - EDGE), y: Math.max(EDGE, window.innerHeight - height - EDGE), width, height };
    },
};

/** Its bottom moves up, then all of it. In a browser window too low for that, CloudTAK uses its phone layout */
function clearOfCallsign(box: Box): Box {
    const panel = rectOf('.gps-panel');
    if (!panel) return box;
    const top = Math.min(panel.top, rectOf('.gps-panel .broadcast-chip')?.top ?? panel.top);
    const apart = box.x >= panel.right || box.x + box.width <= panel.left || box.y + box.height <= top || box.y >= panel.bottom;
    if (apart) return box;

    const bottom = top - GAP;
    if (bottom - box.y >= MIN_HEIGHT) return { ...box, height: bottom - box.y };
    const height = Math.min(box.height, bottom);
    return { ...box, y: bottom - height, height };
}

const storageKey = (name: WindowName) => `meshrelay-window-${name}`;

function isBox(value: unknown): value is Box {
    const box = value as Partial<Box> | null;
    return typeof box === 'object' && [box?.x, box?.y, box?.width, box?.height].every(Number.isFinite)
        && Number(box?.width) > 0 && Number(box?.height) > 0;
}

function savedBox(name: WindowName): Box | undefined {
    try {
        const box: unknown = JSON.parse(load(storageKey(name)) || 'null');
        return isBox(box) ? box : undefined;
    } catch {
        return undefined;
    }
}

function onScreen(box: Box): Box {
    const width = Math.max(MIN_WIDTH, Math.min(box.width, window.innerWidth));
    const height = Math.max(MIN_HEIGHT, Math.min(box.height, window.innerHeight));
    return {
        x: Math.max(0, Math.min(box.x, window.innerWidth - width)),
        y: Math.max(0, Math.min(box.y, window.innerHeight - height)),
        width,
        height,
    };
}

// Shortened first: a tall one would otherwise move up over CloudTAK's top bar
const fitted = (box: Box): Box => clearOfCallsign(onScreen(clearOfCallsign(box)));

/** What was left, or the usual box, made to fit into the browser window as it is now */
export const openingBox = (name: WindowName): Box => fitted(savedBox(name) ?? standard[name]());

/**
 * Saves the box of the window around `content` once the person has moved or
 * resized it. CloudTAK and the browser both do that through its inline style.
 * CloudTAK's own record of the size leaves out the border, so a window opened
 * from it would get smaller each time. On phones there is no such window.
 *
 * Fits the window in again when the browser window changes. What the person
 * chose is kept as it was, and used again when there is room.
 */
export function rememberBox(content: Readonly<ShallowRef<HTMLElement | null>>, name: WindowName): void {
    let pane: HTMLElement | null | undefined;
    let last = '';
    let chosen: Box | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const store = () => {
        if (timer === undefined) return;
        clearTimeout(timer);
        timer = undefined;
        save(storageKey(name), JSON.stringify(chosen));
    };
    const place = () => {
        if (!pane || !last) return;
        const box = chosen ? fitted(chosen) : openingBox(name);
        last = JSON.stringify(box);
        Object.assign(pane.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
    };
    const read = (): Box | undefined => {
        if (!pane) return undefined;
        const { left, top, width, height } = pane.style;
        const box = { x: parseFloat(left), y: parseFloat(top), width: parseFloat(width), height: parseFloat(height) };
        return isBox(box) ? box : undefined;
    };
    const observer = new MutationObserver(() => {
        const box = read();
        if (!box) return;
        const now = JSON.stringify(box);
        const opened = !last; // CloudTAK has just placed it: nobody's choice
        if (now === last) return;
        last = now;
        if (opened) return place(); // CloudTAK may have kept an older place
        chosen = box;
        clearTimeout(timer);
        timer = setTimeout(store, SETTLED_MS);
    });

    onMounted(() => {
        pane = content.value?.closest<HTMLElement>('.resizable-content');
        if (pane) observer.observe(pane, { attributes: true, attributeFilter: ['style'] });
        window.addEventListener('pagehide', store);
        window.addEventListener('resize', place);
    });
    onBeforeUnmount(() => {
        observer.disconnect();
        window.removeEventListener('pagehide', store);
        window.removeEventListener('resize', place);
        store();
    });
}
