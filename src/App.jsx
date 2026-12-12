import { useCallback, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import Sky from './Sky.jsx';
import Planet from './Planet.jsx';
import Player from './Player.jsx';

export default function App() {
  const hudRef = useRef();
  const chargeRef = useRef();
  const flashRef = useRef();
  const fuelRef = useRef();
  const warnRef = useRef();
  const [locked, setLocked] = useState(false);
  const onLockChange = useCallback((v) => setLocked(v), []);

  return (
    <div className="app">
      <Canvas camera={{ fov: 60, near: 0.1, far: 3000 }} dpr={[1, 2]}>
        <color attach="background" args={['#05070d']} />
        <Sky />
        {/* faint bluish fill so the night side isn't pitch black */}
        <directionalLight position={[-100, -40, -80]} intensity={0.12} color="#7aa2ff" />
        <Planet />
        <Player hudRef={hudRef} chargeRef={chargeRef} flashRef={flashRef} fuelRef={fuelRef} warnRef={warnRef} onLockChange={onLockChange} />
      </Canvas>

      <div className="escape-flash" ref={flashRef} />
      <div className="hud" ref={hudRef} />
      <div className="warning" ref={warnRef} />
      <div className="fuel" ref={fuelRef}>
        <div className="fuel-fill" />
        <span>JETPACK</span>
      </div>
      <div className="charge" ref={chargeRef}>
        <div className="charge-fill" />
        <div className="charge-label" />
      </div>
      {!locked && (
        <div className="overlay">
          <h1>Tiny Planet</h1>
          <p className="start">Click to explore</p>
          <p className="tip">The moon circles the planet every 4 minutes: wait until it's overhead, then fly up to it with the lift thruster (E).</p>
          <ul>
            <li><b>W A S D</b> walk (speed builds up to 10 m/s; 5 m/s in water)</li>
            <li><b>Shift</b> run (speed builds up to 30 m/s)</li>
            <li><b>Space</b> jump: 5 m walking, 10 m running. At escape velocity: hold to increase gravity</li>
            <li><b>Mouse</b> look around</li>
            <li><b>Wheel</b> camera distance</li>
            <li><b>F / Right mouse</b> jetpack: gentle push along the ground, never up (recharges over time)</li>
            <li><b>E</b> lift thruster: pushes straight up against gravity, for soft landings (shares jetpack fuel)</li>
            <li>Beyond the atmosphere you have 20 s to get back before you pass out. Once you're back inside it, press Space to wake up. Hit the planet faster than 40 m/s and you shatter. You respawn automatically after shattering, or after 60 s beyond the atmosphere.</li>
            <li><b>Esc</b> release the mouse</li>
          </ul>
        </div>
      )}
      {locked && <div className="crosshint">Esc to release mouse</div>}
    </div>
  );
}
