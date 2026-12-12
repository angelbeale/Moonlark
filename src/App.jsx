import { useCallback, useRef, useState } from 'react';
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

export default function App() {
  const hudRef = useRef();
  const chargeRef = useRef();
  const flashRef = useRef();
  const altRef = useRef();
  const warnRef = useRef();
  const [locked, setLocked] = useState(false);
  const onLockChange = useCallback((v) => setLocked(v), []);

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
          <p className="tip">The moon circles the planet every 4 minutes: wait until it's overhead, then jump and hold Space to beat your wings up to it.</p>
          <ul>
            <li><b>W A S D</b> walk; on deep water you float and paddle (5 m/s)</li>
            <li><b>C</b> (hold) dive under water; let go to bob back up. Drop into deep water fast and you plunge in.</li>
            <li><b>Space</b> jump into the air (3 m); land and you are back to walking</li>
            <li><b>In the air</b>: hold <b>W A S D</b> to glide where you point, sinking slowly (they turn your heading); let go of everything and you tuck your wings and nose-dive; hold <b>Space</b> to flap and climb. The air thins as you rise, so flapping weakens sharply near the edge of the atmosphere; beyond it your wings do nothing and you just coast (the altimeter along the top shows your height above the planet)</li>
            <li><b>Mouse</b> look around</li>
            <li><b>Wheel</b> camera distance</li>
            <li>Beyond the atmosphere or with your head under water, you have 20 s to get back to air before you pass out. Once you're back in the air, press Space to wake up. Hit the planet or a satellite faster than 20 m/s and you vanish in a burst of dust and feathers; harder knocks shed feathers. You respawn automatically after a crash, or after 60 s without air.</li>
            <li><b>Esc</b> release the mouse</li>
          </ul>
        </div>
      )}
      {locked && <div className="crosshint">Esc to release mouse</div>}
    </div>
  );
}
