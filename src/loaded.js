// The models that load on their own (each in its own Suspense): the bird, the crocodiles and the hawk. The
// cover stays over the canvas until all of them are in the scene (see Ready in App.jsx), so the
// world never shows without them.
import { useEffect } from 'react';

const WAIT = ['bird', 'crocs', 'hawk'];
const done = new Set();
let release;
const all = new Promise((r) => { release = r; });

/** Resolves once every model in WAIT is in the scene. */
export const modelsLoaded = () => all;

/** Put inside a model's Suspense, next to it: it mounts only once the model has loaded. */
export function LoadedMark({ name }) {
  useEffect(() => {
    done.add(name);
    if (WAIT.every((n) => done.has(n))) release();
  }, [name]);
  return null;
}
