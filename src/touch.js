// Touch devices (iPad, phones): tilt to move, swipe up to jump and flap.
//
// Tilt: the direction of gravity, measured in the screen's own axes, so "lower the left edge"
// means left whether the iPad is upright or sideways. Measured from how the device was held when
// play began (or resumed, or the screen rotated), so it can be held at any comfortable angle.
//   left / right edge down   → A / D
//   top edge away / toward   → W / S
// Analog, with a small dead zone so a hand-held device doesn't drift.

/**
 * A phone or tablet (iPad, iPhone, Android), as opposed to a laptop or desktop: decides which
 * controls and instructions are shown. Touchscreen laptops count as laptops (their main pointer
 * is a mouse or trackpad). iPads ask for the desktop site and call themselves Macs, but no Mac
 * has a touchscreen.
 */
function isPhoneOrTablet() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (/iPhone|iPad|iPod|Android|Mobile/i.test(ua)) return true;
  if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return true; // iPadOS
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches && !matchMedia('(any-pointer: fine)').matches;
}

export const TOUCH = {
  device: isPhoneOrTablet(),
  tilting: false, // receiving tilt readings
  x: 0, // -1 … 1: A … D
  y: 0, // -1 … 1: S … W
  lastTouch: -1e9, // performance.now() of the last touch (a click right after one came from a finger)
  beats: 0, // swipes up so far: each one is a jump or a wing beat
};

const DEAD = 0.06; // ~3.5° of tilt before anything happens
const FULL = 0.36; // ~21° for full effect
let cal = null; // gravity (screen x, y) when play began
let listening = false;

function screenAngle() {
  // How far the screen is turned from the device's upright position, counterclockwise, in degrees.
  if (typeof window.orientation === 'number') return window.orientation; // Safari
  return (screen.orientation && screen.orientation.angle) || 0;
}

function shape(v) {
  const a = Math.abs(v);
  if (a < DEAD) return 0;
  return Math.sign(v) * Math.min(1, (a - DEAD) / (FULL - DEAD));
}

function onOrientation(e) {
  if (e.beta == null || e.gamma == null) return;
  const b = (e.beta * Math.PI) / 180;
  const g = (e.gamma * Math.PI) / 180;
  // Gravity in the device's axes (x right, y up the upright screen, z out of the screen).
  const gx = Math.cos(b) * Math.sin(g);
  const gy = -Math.sin(b);
  // ...turned into the screen's axes as it's currently shown.
  const t = (screenAngle() * Math.PI) / 180;
  const sx = gx * Math.cos(t) - gy * Math.sin(t);
  const sy = gx * Math.sin(t) + gy * Math.cos(t);
  if (!cal) cal = { x: sx, y: sy };
  TOUCH.x = shape(sx - cal.x); // gravity swinging toward the right edge: the right edge went down
  TOUCH.y = shape(sy - cal.y); // top edge tipped away: gravity's pull down the screen weakens
  TOUCH.tilting = true;
}

/** Measure tilt from how the device is held right now. */
export function recenterTilt() {
  cal = null;
  TOUCH.x = 0;
  TOUCH.y = 0;
}

/** Start reading tilt. Call from a tap: iPadOS asks the player's permission the first time. */
export function startTilt() {
  recenterTilt();
  if (listening || typeof window.DeviceOrientationEvent === 'undefined') return;
  const listen = () => {
    if (listening) return;
    listening = true;
    window.addEventListener('deviceorientation', onOrientation);
    window.addEventListener('orientationchange', recenterTilt);
  };
  const ask = window.DeviceOrientationEvent.requestPermission;
  if (typeof ask === 'function') {
    ask()
      .then((state) => {
        if (state === 'granted') listen();
      })
      .catch(() => {});
  } else listen();
}
