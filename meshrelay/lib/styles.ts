// The plugin's styles are in the page only while the plugin is on.
import css from '../style.css?inline';

let sheet: HTMLStyleElement | undefined;

export function addStyles(): void {
    if (!sheet) {
        sheet = document.createElement('style');
        sheet.dataset.plugin = 'meshrelay';
        sheet.textContent = css;
    }
    if (!sheet.isConnected) document.head.append(sheet);
}

export function removeStyles(): void {
    sheet?.remove();
}
