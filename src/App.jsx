import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import Sky from './Sky.jsx';
import Planet from './Planet.jsx';
import Player from './Player.jsx';
import Effects from './Effects.jsx';
import { ALT_MAX } from './altimeter.js';
import { PLANET_RADIUS, MOON_DISTANCE, MOON_RADIUS, ATMOSPHERE_THICKNESS } from './world.js';

// Landmarks on the altimeter (metres above the planet's surface).
const SAT_BAND = [50, 200];
const MARKS = [
  { alt: MOON_DISTANCE - MOON_RADIUS - PLANET_RADIUS, label: 'MOON', kind: 'moon' },
  { alt: ATMOSPHERE_THICKNESS, label: 'EDGE OF AIR', kind: 'edge' },
];
const pct = (alt) => `${(alt / ALT_MAX) * 100}%`;

/** Altitude scale across the top of the screen; Player moves the needle. */
function Altimeter({ altRef }) {
  const ticks = [];
  for (let a = 0; a <= ALT_MAX; a += 10) ticks.push(a);
  return (
    <div className="altimeter" ref={altRef}>
      <div className="alt-band" style={{ left: pct(SAT_BAND[0]), width: pct(SAT_BAND[1] - SAT_BAND[0]) }}>
        <span>SATELLITES</span>
      </div>
      <div className="alt-track" />
      {ticks.map((a) => (
        <div key={a} className={a % 50 ? 'alt-tick' : 'alt-tick major'} style={{ left: pct(a) }}>
          {a % 50 === 0 && <span>{a}</span>}
        </div>
      ))}
      {MARKS.map((m) => (
        <div key={m.label} className={`alt-mark ${m.kind}`} style={{ left: pct(m.alt) }}>
          <span>{m.label}</span>
        </div>
      ))}
      <div className="alt-needle">
        <span className="alt-readout">0 m</span>
      </div>
    </div>
  );
}

const HINT_TIME = 5000; // ms the controls stay up at the start, unless used sooner
const HINTS = [
  { id: 'wasd', keys: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], label: 'W A S D', text: 'walk; in the air, glide where you point' },
  { id: 'space', keys: ['Space'], label: 'Space', text: 'jump; hold in the air to flap' },
];

/** The controls, shown when play begins: each one goes once it's used, all of them after 5 s. */
function Hints({ started }) {
  const [used, setUsed] = useState({});
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!started) return undefined;
    const timer = setTimeout(() => setExpired(true), HINT_TIME);
    const down = (e) => {
      const h = HINTS.find((x) => x.keys.includes(e.code));
      if (h) setUsed((u) => (u[h.id] ? u : { ...u, [h.id]: true }));
    };
    window.addEventListener('keydown', down);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', down);
    };
  }, [started]);
  if (!started) return null;
  return (
    <div className="hints">
      {HINTS.map((h) => (
        <div key={h.id} className={`hint${used[h.id] || expired ? ' gone' : ''}`}>
          <b>{h.label}</b> {h.text}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const hudRef = useRef();
  const chargeRef = useRef();
  const flashRef = useRef();
  const altRef = useRef();
  const warnRef = useRef();
  const [locked, setLocked] = useState(false);
  const [started, setStarted] = useState(false); // play has begun (the first click into the game)
  const onLockChange = useCallback((v) => {
    setLocked(v);
    if (v) setStarted(true);
  }, []);

  return (
    <div className="app">
      <Canvas camera={{ fov: 60, near: 0.1, far: 3000 }} dpr={[1, 1.25]}>
        <color attach="background" args={['#05070d']} />
        <Sky />
        <Planet />
        <Effects />
        <Player hudRef={hudRef} chargeRef={chargeRef} flashRef={flashRef} altRef={altRef} warnRef={warnRef} onLockChange={onLockChange} />
      </Canvas>

      <div className="escape-flash" ref={flashRef} />
      <div className="hud" ref={hudRef} />
      <div className="warning" ref={warnRef} />
      <Altimeter altRef={altRef} />
      <div className="charge" ref={chargeRef}>
        <div className="charge-fill" />
        <div className="charge-label" />
      </div>
      {!locked && (
        <div className="overlay">
          <h1>Tiny Planet</h1>
          <p className="start">Click to explore</p>
        </div>
      )}
      <Hints started={started} />
    </div>
  );
}
