import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import Sky from './Sky.jsx';
import { modelsLoaded } from './loaded.js';
import Planet, { Layer, NEW_WORLD, warmUp, Held, FreedWhenGone } from './Planet.jsx';
import { WORLD_A, WORLD_B, WORLD_C, WORLDS } from './world.js';
import WildDogs from './WildDogs.jsx';
import Crocodiles, { SeaCroc, LakeShark, MarshCrocs } from './Crocodiles.jsx';
import Hawk from './Hawk.jsx';
import Player from './Player.jsx';
import Effects, { COMPOSER } from './Effects.jsx';
import Rain from './Rain.jsx';
import Lightning from './Lightning.jsx';
import MarshHawks from './MarshHawks.jsx';
import { TOUCH } from './touch.js';
import { THREAT } from './threats.js';
import { DIVE_KEYS, DIVE_LABEL, isDiveKey } from './diveKey.js';
import Bench, { BENCH } from './Bench.jsx';

const HINT_TIME = 10000; // ms the controls stay up at the start, unless used sooner
const HINT_LINGER = 500; // ms a control stays up after it's first used
const HINTS = TOUCH.device
  ? [
      { id: 'hold', keys: [], label: 'Hold', text: 'a finger down to move and glide' },
      { id: 'drag', keys: [], label: 'Drag', text: 'left and right to steer' },
      { id: 'space', keys: [], label: 'Swipe up', text: 'to jump and fly' },
      { id: 'dive', keys: [], label: 'Swipe down', text: 'to nose dive and swim under' },
    ]
  : [
      { id: 'wasd', keys: ['KeyW', 'KeyA', 'KeyS', 'KeyD'], label: 'W A S D', text: 'move and glide' },
      { id: 'mouse', keys: [], label: 'Mouse', text: 'steer' },
      { id: 'space', keys: ['Space'], label: 'Spacebar', text: 'jump and fly' },
      { id: 'dive', keys: DIVE_KEYS, label: DIVE_LABEL, text: 'nose dive and swim under' },
      { id: 'wolf', keys: ['KeyC'], label: 'C', text: 'change into the wolf and back' },
    ];

/** The hawk coming from off the screen: a soft shadow along the edge it's on (it fades in and out, never flashes). */
/**
 * Its children mount once the new world's ground and plants are up (a moment after play starts), or
 * when it's first seen if that's sooner, and then stay; their shaders are prepared just after, so
 * going through an opening into it doesn't stall (user).
 */
function NewWorldOnly({ children }) {
  const [seen, setSeen] = useState(false);
  const { gl, scene, camera } = useThree();
  useFrame(() => { if (!seen && (WORLDS.cam === WORLD_B || NEW_WORLD.built)) setSeen(true); });
  useEffect(() => {
    if (!seen) return;
    const t = [1500, 5000].map((ms) => setTimeout(() => warmUp(gl, scene, camera), ms)); // (again later: the dogs load in their own time)
    return () => t.forEach(clearTimeout);
  }, [seen, gl, scene, camera]);
  return seen ? children : null;
}

/** Its children only while the marsh world is up (Planet.jsx MarshWorld). */
function MarshOnly({ children }) {
  const [on, setOn] = useState(false);
  useFrame(() => { if (on !== WORLD_C.built) setOn(WORLD_C.built); });
  return on ? children : null;
}

function ThreatEdge() {
  const ref = useRef();
  useEffect(() => {
    let id;
    const tick = () => {
      id = requestAnimationFrame(tick);
      const { x, y, a } = THREAT.hawkEdge;
      const el = ref.current;
      if (!el) return;
      const o = a < 0.01 ? 0 : a * 0.7;
      el.style.opacity = o.toFixed(3);
      if (o) el.style.transform = `translate(-50%, -50%) translate(${(x * 62).toFixed(1)}vw, ${(-y * 62).toFixed(1)}vh)`;
    };
    tick();
    return () => cancelAnimationFrame(id);
  }, []);
  return <div className="threat-edge" ref={ref} />;
}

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
 * The keyboard's answer to the touch guide's dive arrow: the first time the hawk is seen coming after the
 * bird from behind ('hawk-chase', sent by Hawk.jsx as long as it's so), the
 * starting controls' line for the dive key comes back, till it's pressed. (Not over the starting controls.)
 */
function ChaseHint({ started }) {
  const [state, setState] = useState('waiting'); // waiting → shown → gone
  const since = useRef(0);
  useEffect(() => {
    if (started && !since.current) since.current = performance.now();
  }, [started]);
  useEffect(() => {
    const chased = () => {
      if (!since.current || performance.now() - since.current < HINT_TIME) return; // (the starting controls are still up)
      setState((st) => (st === 'waiting' ? 'shown' : st));
    };
    const down = (e) => { if (isDiveKey(e.code)) setState((st) => (st === 'shown' ? 'gone' : st)); };
    window.addEventListener('hawk-chase', chased);
    window.addEventListener('keydown', down);
    return () => { window.removeEventListener('hawk-chase', chased); window.removeEventListener('keydown', down); };
  }, []);
  if (!started || state === 'waiting') return null;
  return (
    <div className="hints">
      <div className={`hint${state === 'gone' ? ' gone' : ''}`}>
        <b>{DIVE_LABEL}</b> nose dive
      </div>
    </div>
  );
}

/**
 * Touch screens get a first-flight guide instead of written instructions: a blinking arrow to
 * swipe up, then (once the bird is 15 m up) a blinking line to hold a finger down and glide. The first
 * time the hawk is seen coming after the bird from behind, the same arrow pointing down, to dive (until a swipe down, or DIVE_GUIDE_TIME).
 */
const DIVE_GUIDE_TIME = 8; // s
function FlightGuide({ started, paused }) {
  const [stage, setStage] = useState('swipe'); // swipe → glide → done
  const [dive, setDive] = useState('waiting'); // waiting → chased → shown → done
  useEffect(() => {
    const next = (e) => {
      if (e.detail === 'high') setStage((st) => (st === 'swipe' ? 'glide' : st));
      if (e.detail === 'glide') setStage('done');
      if (e.detail === 'dive') setDive((d) => (d === 'shown' ? 'done' : d));
    };
    const chased = () => setDive((d) => (d === 'waiting' ? 'chased' : d));
    window.addEventListener('game-input', next);
    window.addEventListener('hawk-chase', chased);
    return () => { window.removeEventListener('game-input', next); window.removeEventListener('hawk-chase', chased); };
  }, []);
  // (Straight away, over the flight guide if that's still up; it comes back after.)
  useEffect(() => {
    if (dive === 'chased') setDive('shown');
    if (dive !== 'shown' || paused) return undefined;
    const t = setTimeout(() => setDive('done'), DIVE_GUIDE_TIME * 1000);
    return () => clearTimeout(t);
  }, [dive, stage, paused]);
  if (!started || paused) return null;
  if (dive === 'shown' || stage === 'done') {
    if (dive !== 'shown') return null;
    return (
      <div className="guide" key="dive">
        <svg className="guide-mark" viewBox="0 0 100 160" width="110" height="176" aria-hidden="true">
          <path d="M50 8 L88 58 H62 V152 H38 V58 H12 Z" fill="#fff" transform="rotate(180 50 80)" />
        </svg>
        <p className="guide-text">dive</p>
      </div>
    );
  }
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
 *
 * Nothing is drawn until then (the canvas's frame loop is held: onGo starts it). Drawn as it
 * loaded, each frame waited on every new material's shaders in turn; held, they're all handed to
 * the driver at once and it prepares them side by side (compileAsync), the world's while the
 * models are still loading, then the models'.
 */
/**
 * The picture's sharpness follows the frame rate (user, 2026-12-22: speed on the phone): every 2 s of
 * play, below 30 frames a second it's drawn a step softer, and kept so only if that helped (where the
 * processor, not the graphics, holds it back, it doesn't); with frames to spare, a step sharper again.
 */
const DPR_MAX = 1.25, DPR_MIN = 0.7;
const LATE_MOST = 0.03; // (share of late frames that lowers the sharpness)
const LATE_CALM = 12; // (s without late frames before it is raised again)
function AutoQuality({ active }) {
  const setDpr = useThree((s) => s.setDpr);
  const st = useRef({ t: 0, n: 0, dpr: null, tried: null, hold: 0, dts: [], calm: 0 });
  useFrame((state, dt) => {
    const q = st.current;
    const top = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    q.dpr ??= top;
    if (!active || dt > 0.5) { q.t = 0; q.n = 0; q.dts.length = 0; return; } // (paused, or back from another tab)
    q.hold -= dt;
    q.t += dt; q.n++; q.dts.push(dt);
    if (q.t < 2) return;
    const avg = q.t / q.n;
    // Late frames (user, 2026-12-27: choppy camera on the PC at 60 a second on average): a frame
    // taking half again the screen's beat or more. A few in a hundred make the view judder.
    const beat = [...q.dts].sort((a, b) => a - b)[q.dts.length >> 2];
    const late = q.dts.filter((d) => d > beat * 1.5).length / q.dts.length;
    q.calm = late < 0.005 ? q.calm + q.t : 0;
    q.t = 0; q.n = 0; q.dts.length = 0;
    const set = (d) => { q.dpr = d; setDpr(d); COMPOSER.current?.current?.setSize(state.size.width, state.size.height); };
    if (q.tried) { // (the step down just taken: did it help?)
      if (avg > q.tried.avg * 0.92 && late > q.tried.late * 0.6) { set(q.tried.from); q.hold = 30; } else q.hold = 20;
      q.tried = null;
      return;
    }
    if (q.hold > 0) return;
    if ((avg > 1 / 30 || late > LATE_MOST) && q.dpr > DPR_MIN + 0.01) { q.tried = { avg, late, from: q.dpr }; set(Math.max(DPR_MIN, Math.round((q.dpr - 0.15) * 100) / 100)); }
    else if (avg < 1 / 55 && q.calm >= LATE_CALM && q.dpr < top - 0.01) { set(Math.min(top, Math.round((q.dpr + 0.1) * 100) / 100)); q.hold = 6; q.calm = 0; }
  });
  return null;
}

function Ready({ onReady, onGo }) {
  const { gl, scene, camera } = useThree();
  const state = useRef({ compiled: false, frames: 0, done: false });
  useEffect(() => {
    let live = true;
    const done = () => { if (live) state.current.compiled = true; };
    // (Into an offscreen target, as the effects draw the scene: on the screen itself three would
    // build each material for its tone mapping and colour space, and the frames need others.)
    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
    const compile = () => {
      const prev = gl.getRenderTarget();
      gl.setRenderTarget(target);
      try { return gl.compileAsync ? gl.compileAsync(scene, camera) : Promise.resolve(gl.compile(scene, camera)); } finally { gl.setRenderTarget(prev); }
    };
    const go = () => { target.dispose(); if (live) { onGo(); done(); } };
    // The world now, then the bird, the crocodiles and the hawk once they're in (they load on their own).
    compile()
      .catch(() => {})
      .then(modelsLoaded)
      .then(compile)
      .then(go, go);
    const fallback = setTimeout(go, 20000);
    return () => { live = false; clearTimeout(fallback); };
  }, [gl, scene, camera, onGo]);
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
  const onReady = useCallback(() => { setReady(true); WORLDS.ready = true; }, []);
  const [drawing, setDrawing] = useState(false); // frames are being drawn (see Ready)
  const onGo = useCallback(() => setDrawing(true), []);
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
    // (The built game doesn't ask the driver for each shader's error log: asking waits for it to finish
    // compiling, there and then, which stalled the first seconds of play (user 2026-12-22). ?checkShaders: on.)
    if (import.meta.env.PROD && !/checkShaders/.test(location.search)) gl.debug.checkShaderErrors = false;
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
      <Canvas camera={{ fov: 60, near: 0.1, far: 3000 }} dpr={[1, 1.25]} frameloop={drawing ? 'always' : 'never'} onCreated={onCreated}>
        <color attach="background" args={['#05070d']} />
        <Sky />
        <Planet />
        {/* (The crocodiles belong to the first world: not seen in the new one.) */}
        <Layer layer={WORLD_A.layer}>
          <Crocodiles />
        </Layer>
        {/* (The hawk belongs to the first world: not seen in the new one: user.) */}
        <Layer layer={WORLD_A.layer}>
          <Hawk />
        </Layer>
        {/* (The new world's wild dogs: loaded the first time it's seen.) */}
        <NewWorldOnly>
          <Layer layer={WORLD_B.layer}>
            {/* (Out of sight till their shaders are ready, all their models in: Planet.jsx Held.) */}
            <Suspense fallback={null}>
              <Held layer={WORLD_B.layer}>
                <WildDogs />
                <SeaCroc />
                <LakeShark />
                {/* (The two little ocean sharks taken out, user 2026-12-22: for speed.) */}
              </Held>
            </Suspense>
          </Layer>
        </NewWorldOnly>
        {/* (The marsh world's alligators: once it's up.) */}
        <MarshOnly>
          <FreedWhenGone>
            <Layer layer={WORLD_C.layer}>
              <MarshCrocs />
              <MarshHawks />
            </Layer>
          </FreedWhenGone>
        </MarshOnly>
        <Rain />
        <Lightning />
        <Effects />
        <Player hudRef={hudRef} chargeRef={chargeRef} warnRef={warnRef} onPauseChange={onPauseChange} />
        {BENCH && <Bench />}
        <Ready onReady={onReady} onGo={onGo} />
        <AutoQuality active={started && !paused} />
      </Canvas>
      <div className={'cover' + (ready ? ' gone' : '')} />
      {lost && (
        <div className="lost" onClick={() => location.reload()}>
          The graphics were reset by the browser. Click to reload.
        </div>
      )}

      <ThreatEdge />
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
      {TOUCH.device ? <FlightGuide started={started} paused={paused} /> : <><Hints started={started} /><ChaseHint started={started} /></>}
    </div>
  );
}
