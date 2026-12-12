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
        <Player hudRef={hudRef} chargeRef={chargeRef} flashRef={flashRef} fuelRef={fuelRef} onLockChange={onLockChange} />
      </Canvas>

      <div className="escape-flash" ref={flashRef} />
      <div className="hud" ref={hudRef} />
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
          <p className="tip">Stand in the glowing ring under the moon and charge a big jump to reach it.</p>
          <ul>
            <li><b>W A S D</b> walk (hold to build speed, up to 28 m/s)</li>
            <li><b>Shift</b> build speed twice as fast</li>
            <li><b>Space</b> hold to charge (no limit), release to jump. At escape velocity: hold to increase gravity</li>
            <li><b>Mouse</b> look around</li>
            <li><b>Wheel</b> camera distance</li>
            <li><b>F / Right mouse</b> jetpack: gentle push along the ground, never up (recharges over time)</li>
            <li><b>R</b> respawn</li>
            <li><b>Esc</b> release the mouse</li>
          </ul>
        </div>
      )}
      {locked && <div className="crosshint">Esc to release mouse</div>}
    </div>
  );
}
