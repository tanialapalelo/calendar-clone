/** Fired on `window` after events changed somewhere other than the grid itself. */
export const CHANGED_EVENT = 'calclone:events-changed';

export const announceChange = () => window.dispatchEvent(new Event(CHANGED_EVENT));
