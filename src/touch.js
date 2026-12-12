// Touch devices (iPad, iPhone, Android): the controls and instructions for a finger.
//   drag left / right   → turn the camera (like the mouse on a computer)
//   hold a finger down  → move forward where the camera points (like W): walk, or glide in the air
//   swipe up            → jump on the ground; one wing beat in the air
//   swipe down          → nose dive (until the next touch)
// The gestures themselves are read in Player.jsx; this module holds what they add up to.

/**
 * A phone or tablet, as opposed to a laptop or desktop: decides which controls and instructions
 * are shown. Touchscreen laptops count as laptops (their main pointer is a mouse or trackpad).
 * iPads ask for the desktop site and call themselves Macs, but no Mac has a touchscreen.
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
  fingers: 0, // fingers on the screen right now: any finger down moves the bird forward
  lastTouch: -1e9, // performance.now() of the last touch (a click right after one came from a finger)
  beats: 0, // swipes up so far: each one is a jump or a wing beat
  dives: 0, // swipes down so far: each one starts a nose dive
  presses: 0, // fingers put down so far (a new touch ends a swipe-down dive)
};

/** Pixels of sideways drag → radians of camera turn (the mouse uses 0.0025 per pixel of movement). */
export const DRAG_TURN = 0.006;
