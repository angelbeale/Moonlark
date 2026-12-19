// The hawk's call as it starts an attack: a few quick, falling yelps, made here (no recording). Quieter
// with distance, and from the side it's on. The only sound in the game: VOLUME 0 turns it off.
const VOLUME = 0.12;
const REACH = 120; // m: beyond this it isn't heard
let ctx = null;
export function hawkCall(from, cam, right) {
  if (!VOLUME || typeof window === 'undefined') return;
  const dx = from.x - cam.x, dy = from.y - cam.y, dz = from.z - cam.z;
  const dist = Math.hypot(dx, dy, dz);
  const loud = VOLUME * Math.max(0, 1 - dist / REACH);
  if (loud < 0.005) return;
  try {
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const out = ctx.createGain();
    out.gain.value = loud;
    const band = ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1900;
    band.Q.value = 1.2;
    out.connect(band);
    if (ctx.createStereoPanner) {
      const pan = ctx.createStereoPanner();
      pan.pan.value = Math.max(-0.8, Math.min(0.8, (dx * right.x + dy * right.y + dz * right.z) / Math.max(dist, 1)));
      band.connect(pan).connect(ctx.destination);
    } else band.connect(ctx.destination);
    for (let i = 0; i < 5; i++) {
      const at = ctx.currentTime + 0.02 + i * 0.14;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      const f = 1500 - i * 70;
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f * 0.8, at);
      osc.frequency.linearRampToValueAtTime(f * 1.15, at + 0.03);
      osc.frequency.exponentialRampToValueAtTime(f * 0.7, at + 0.12);
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(1 - i * 0.12, at + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, at + 0.125);
      osc.connect(g).connect(out);
      osc.start(at);
      osc.stop(at + 0.13);
    }
  } catch { /* no sound: never mind */ }
}
