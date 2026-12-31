// What is in a floating window grows and shrinks with it
import { onBeforeUnmount, onMounted } from 'vue';
import type { ShallowRef } from 'vue';

const clamp = (min: number, value: number, max: number) => Math.min(max, Math.max(min, value));

/**
 * Calls `apply` with the size of the window's inside over the size it was drawn
 * for, before the first paint and in the same frame as every change. Watches
 * the window and not the content, so an emergency or a message coming in never
 * changes the size of anything.
 */
function followSize(content: Readonly<ShallowRef<HTMLElement | null>>, drawnFor: { width: number; height: number }, apply: (el: HTMLElement, ratio: number) => void): void {
    const observer = new ResizeObserver(([{ target }]) => {
        const { offsetWidth, offsetHeight } = target as HTMLElement; // with the scroll bar, which comes and goes
        if (content.value && offsetWidth && offsetHeight) {
            apply(content.value, Math.min(offsetWidth / drawnFor.width, offsetHeight / drawnFor.height));
        }
    });
    onMounted(() => {
        const inside = content.value?.closest('.floating-pane-body') ?? content.value?.parentElement;
        if (inside) observer.observe(inside);
    });
    onBeforeUnmount(() => observer.disconnect());
}

/** The talk window. Its text stops shrinking while it can still be read; the talk button goes on */
export function scaleTalkWindow(content: Readonly<ShallowRef<HTMLElement | null>>): void {
    followSize(content, { width: 400, height: 790 }, (el, ratio) => {
        const scale = clamp(0.9, ratio, 2);
        el.style.setProperty('--mr-scale', String(scale));
        el.style.setProperty('--mr-ptt', `${clamp(84, 150 * ratio, 300) / scale}px`);
    });
}

/** The words under a body cam's picture; the picture takes what is left */
export function scaleBodycam(content: Readonly<ShallowRef<HTMLElement | null>>): void {
    followSize(content, { width: 480, height: 370 }, (el, ratio) => {
        el.style.setProperty('--mr-scale', String(clamp(0.9, ratio, 1.6)));
    });
}
