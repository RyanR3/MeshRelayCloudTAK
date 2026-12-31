// Signing in happens on MeshRelay's own page, in a small window. This page
// only asks the server, every two seconds, whether it is done.
import { ref } from 'vue';
import { serverOrigin, whoAmI } from './server.ts';

const POLL_MS = 2000;
const GIVE_UP_MS = 5 * 60 * 1000;

export const waitingForSignIn = ref(false);
let round = 0;

export function stopWaiting(): void {
    round++;
    waitingForSignIn.value = false;
}

/** Call from a click, or the browser blocks the window. Throws when it did */
export async function signIn(url: string, done: () => void): Promise<void> {
    const origin = serverOrigin();
    const popup = window.open(url, 'meshrelay-signin', 'popup,width=520,height=700');
    if (!popup) throw new Error('The browser blocked the sign-in window. Allow pop-ups for this page.');

    const mine = ++round;
    waitingForSignIn.value = true;
    const until = Date.now() + GIVE_UP_MS;
    while (Date.now() < until) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS));
        if (mine !== round) return;
        const who = await whoAmI(origin);
        if (mine !== round) return;
        if (who.kind === 'ok' || who.kind === 'not-allowed') {
            popup.close(); // MeshRelay's page closes itself too; either may be refused
            stopWaiting();
            done();
            return;
        }
    }
    stopWaiting();
}
