// What the views need from CloudTAK. index.ts, which has the plugin API, fills this in.

export type ShowOptions = {
    /** Opens the popup of this unit's dot, if it has one */
    key?: string;
    /** At least this close; 15 if left out */
    zoom?: number;
    /** The page is covered down to here: centre in what is below */
    coveredTo?: number;
};

export const talkWindow = {
    open: () => {},
    close: () => {},
};

export const logWindow = {
    open: () => {},
    close: () => {},
};

export const map = {
    /** Centres the map, zooming in when it is far out */
    show: (lat: number, lon: number, how: ShowOptions = {}) => { void lat; void lon; void how; },
    /** Zooms to every MeshRelay unit with a position */
    fitAll: () => {},
    /** Closes the popups of MeshRelay units */
    closePopup: () => {},
};

export const bodycamWindow = {
    /** Opens it, or gives the open one another title */
    open: (title: string) => { void title; },
    close: () => {},
    isOpen: () => false,
    /** On a phone CloudTAK shows windows full screen, over all others */
    coversAll: () => false,
};
