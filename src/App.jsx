import { useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import Sky from './Sky.jsx';
import { modelsLoaded } from './loaded.js';
import Planet from './Planet.jsx';
import Crocodiles from './Crocodiles.jsx';
import Hawk from './Hawk.jsx';
import Player from './Player.jsx';
import Effects from './Effects.jsx';
import Rain from './Rain.jsx';
import { TOUCH } from './touch.js';
import Bench, { BENCH } from './Bench.jsx';

const HINT_TIME = 10000; // ms the controls stay up at the start, unless used sooner
const HINT_LINGER = 500; // ms a control stays up after it's first used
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

/** The controls, shown when play begins: each one goes half a second after it's first used, all of them after 10 s. */
function Hints({ started }) {
  const [used, setUsed] = useState({});
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    if (!started) return undefined;
    const timer = setTimeout(() => setExpired(true), HINT_TIME);
    const pending = new Set();
    const timers = [];
    const use = (id) => {
      if (pending.has(id)) return;
      pending.add(id);
      timers.push(setTimeout(() => setUsed((u) => ({ ...u, [id]: true })), HINT_LINGER));
    };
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
      timers.forEach(clearTimeout);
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

/**
 * Touch screens get a first-flight guide instead of written instructions: a blinking arrow to
 * swipe up, then (once the bird is 15 m up) a blinking line to hold a finger down and glide.
 */
function FlightGuide({ started, paused }) {
  const [stage, setStage] = useState('swipe'); // swipe → glide → done
  useEffect(() => {
    const next = (e) => {
      if (e.detail === 'high') setStage((st) => (st === 'swipe' ? 'glide' : st));
      if (e.detail === 'glide') setStage('done');
    };
    window.addEventListener('game-input', next);
    return () => window.removeEventListener('game-input', next);
  }, []);
  if (!started || paused || stage === 'done') return null;
  return (
    <div className="guide" key={stage}>
      {stage === 'swipe' ? (
        <svg className="guide-mark" viewBox="0 0 100 160" width="110" height="176" aria-hidden="true">
          <path d="M50 8 L88 58 H62 V152 H38 V58 H12 Z" fill="#fff" />
        </svg>
      ) : (
        <svg className="guide-mark" viewBox="0 0 320 60" width="320" height="60" aria-hidden="true">
          <path d="M4 30 L40 6 V24 H280 V6 L316 30 L280 54 V36 H40 V54 Z" fill="#fff" />
        </svg>
      )}
      <p className="guide-text">{stage === 'swipe' ? 'swipe' : 'hold to glide'}</p>
    </div>
  );
}

/**
 * Holds a cover over the canvas until the whole scene is ready: every material compiled (which
 * the graphics driver can finish one by one, so the first frames drew the bird before the
 * world), then a few frames drawn. Then the cover fades away.
 */
function Ready({ onReady }) {
  const { gl, scene, camera } = useThree();
  const state = useRef({ compiled: false, frames: 0, done: false });
  useEffect(() => {
    let live = true;
    const done = () => { if (live) state.current.compiled = true; };
    // First the bird and the crocodiles (they load on their own), then compile everything.
    modelsLoaded()
      .then(() => (gl.compileAsync ? gl.compileAsync(scene, camera) : gl.compile(scene, camera)))
      .then(done, done);
    const fallback = setTimeout(done, 20000);
    return () => { live = false; clearTimeout(fallback); };
  }, [gl, scene, camera]);
  useFrame((_, dt) => {
    const s = state.current;
    if (s.done || !s.compiled) return;
    // A few quick frames in a row: everything is drawing.
    s.frames = dt < 0.1 ? s.frames + 1 : 0;
    if (s.frames >= 4) { s.done = true; onReady(); }
  });
  return null;
}

export default function App() {
  const hudRef = useRef();
  const chargeRef = useRef();
  const warnRef = useRef();
  const [paused, setPausedState] = useState(true); // starts paused, behind "tap to play"
  const [started, setStarted] = useState(false); // play has begun (the first time it's unpaused)
  const [ready, setReady] = useState(false); // the scene has been prepared and drawn (see Ready)
  const onReady = useCallback(() => setReady(true), []);
  // While it loads the screen stays black: "tap to play" waits for the scene and for its font
  // (at most 4 s for the font), so it never shows early or in a stand-in font.
  const [fontIn, setFontIn] = useState(false);
  useEffect(() => {
    const go = () => setFontIn(true);
    const t = setTimeout(go, 4000);
    if (document.fonts && document.fonts.load) document.fonts.load("88px 'Babylonica'").then(go, go);
    else go();
    return () => clearTimeout(t);
  }, []);
  // The loading circle (in index.html) fades when "tap to play" shows, and is then taken away.
  useEffect(() => {
    const spin = document.getElementById('spin');
    if (!ready || !fontIn || !spin) return undefined;
    spin.classList.add('gone');
    const t = setTimeout(() => spin.remove(), 600);
    return () => clearTimeout(t);
  }, [ready, fontIn]);
  // If the browser drops the 3D context (the graphics driver reset, e.g. a frame took too long),
  // say so and offer a reload, instead of leaving a black screen.
  const [lost, setLost] = useState(false);
  const onCreated = useCallback(({ gl }) => {
    gl.domElement.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      console.warn('WebGL context lost');
      setLost(true);
    });
  }, []);
  const onPauseChange = useCallback((v) => {
    setPausedState(v);
    if (!v) setStarted(true);
  }, []);

  return (
    <div className="app">
      <Canvas camera={{ fov: 60, near: 0.1, far: 3000 }} dpr={[1, 1.25]} onCreated={onCreated}>
        <color attach="background" args={['#05070d']} />
        <Sky />
        <Planet />
        <Crocodiles />
        <Hawk />
        <Rain />
        <Effects />
        <Player hudRef={hudRef} chargeRef={chargeRef} warnRef={warnRef} onPauseChange={onPauseChange} />
        {BENCH && <Bench />}
        <Ready onReady={onReady} />
      </Canvas>
      <div className={'cover' + (ready ? ' gone' : '')} />
      {lost && (
        <div className="lost" onClick={() => location.reload()}>
          The graphics were reset by the browser. Click to reload.
        </div>
      )}

      <div className="hud" ref={hudRef} />
      <div className="warning" ref={warnRef} />
      <div className="charge" ref={chargeRef}>
        <div className="charge-fill" />
        <div className="charge-label" />
      </div>
      {paused && ready && fontIn && (
        <div className="overlay">
          <p className="start script">tap to play</p>
        </div>
      )}
      {TOUCH.device ? <FlightGuide started={started} paused={paused} /> : <Hints started={started} />}
      {TOUCH.device && !paused && (
        <button className="pause-button" aria-label="Pause" onClick={() => window.dispatchEvent(new Event('game-pause'))}>
          <span />
          <span />
        </button>
      )}
    </div>
  );
}
