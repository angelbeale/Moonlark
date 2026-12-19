// The nose-dive key (user): Alt, or Command on a Mac (Option works there too).
// Not Ctrl: with W, Chrome takes Ctrl+W to close the tab, and a page cannot stop it. Command+W does
// the same on a Mac, so Player.jsx has the browser ask before leaving while Command is held.
export const IS_MAC = /Mac/.test(navigator.platform);
export const DIVE_KEYS = IS_MAC ? ['MetaLeft', 'MetaRight', 'AltLeft', 'AltRight'] : ['AltLeft', 'AltRight'];
export const DIVE_LABEL = IS_MAC ? 'Command' : 'Alt';
export const isDiveKey = (code) => DIVE_KEYS.includes(code);
/** Keys the game uses along with the dive key: their browser shortcuts (menu, address bar, back, save) are held off. */
const WITH_DIVE = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
export const takesShortcut = (e) => isDiveKey(e.code) || ((e.altKey || (IS_MAC && e.metaKey)) && WITH_DIVE.includes(e.code));
