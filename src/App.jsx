import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas } from '@react-three/fiber';
import Sky from './Sky.jsx';
import Planet from './Planet.jsx';
import Player from './Player.jsx';
import Effects from './Effects.jsx';
import { TOUCH } from './touch.js';

const HINT_TIME = 10000; // ms the controls stay up at the start, unless used sooner
const HINTS = TOUCH.device
  ? [
      { id: 'hold', keys: [], label: 'Hold', text: 'a finger down to move and glide' },
      { id: 'drag', keys: [], label: 'Drag', text: 'left and right to steer' },
      { id: 'space', keys: [], label: 'Swipe up', text: 'to jump and fly' },
      { id: 'dive', keys: [], label: 'Swipe down', text: 'to nose dive' },
    ]
  : [
      { id: 'wasd', keys: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], label: 'W A S D', text: 'move and glide' },
      { id: 'mouse', keys: [], label: 'Mouse', text: 'steer' },
      { id: 'space', keys: ['Space'], label: 'Spacebar', text: 'jump and fly' },
    ];

/** The controls, shown when play begins: each one goes once it's used, all of them after 10 s. */
function Hints({ started }) {
  const [used, setUsed] = useState({});
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!started) return undefined;
    const timer = setTimeout(() => setExpired(true), HINT_TIME);
    const use = (id) => setUsed((u) => (u[id] ? u : { ...u, [id]: true }));
    const down = (e) => {
      const h = HINTS.find((x) => x.keys.includes(e.code));
      if (h) use(h.id);
    };
    const touched = (e) => use(e.detail); // hold, drag or swipe, from the player
    const moved = (e) => {
      if (document.pointerLockElement && (Math.abs(e.movementX) > 2 || Math.abs(e.movementY) > 2)) use('mouse');
    };
    window.addEventListener('keydown', down);
    window.addEventListener('mousemove', moved);
    window.addEventListener('game-input', touched);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', down);
      window.removeEventListener('mousemove', moved);
      window.removeEventListener('game-input', touched);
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
  const warnRef = useRef();
  const [paused, setPausedState] = useState(true); // starts paused, behind "Click to play"
  const [started, setStarted] = useState(false); // play has begun (the first time it's unpaused)
  const onPauseChange = useCallback((v) => {
    setPausedState(v);
    if (!v) setStarted(true);
  }, []);

  return (
    <div className="app">
      <Canvas camera={{ fov: 60, near: 0.1, far: 3000 }} dpr={[1, 1.25]}>
        <color attach="background" args={['#05070d']} />
        <Sky />
        <Planet />
        <Effects />
        <Player hudRef={hudRef} chargeRef={chargeRef} flashRef={flashRef} warnRef={warnRef} onPauseChange={onPauseChange} />
      </Canvas>

      <div className="escape-flash" ref={flashRef} />
      <div className="hud" ref={hudRef} />
      <div className="warning" ref={warnRef} />
      <div className="charge" ref={chargeRef}>
        <div className="charge-fill" />
        <div className="charge-label" />
      </div>
      {paused && (
        <div className="overlay">
          <p className="start">{TOUCH.device ? 'Tap to play' : 'Click to play'}</p>
        </div>
      )}
      <Hints started={started} />
      {TOUCH.device && !paused && (
        <button className="pause-button" aria-label="Pause" onClick={() => window.dispatchEvent(new Event('game-pause'))}>
          <span />
          <span />
        </button>
      )}
    </div>
  );
}
