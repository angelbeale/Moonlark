// What can hurt the bird, and how it finds the bird: the player publishes its state here every
// frame, with a way to be eaten; the crocodiles (Crocodiles.jsx) read it.
export const THREAT = {
  player: null, // the player's state (pos, vel, under, broken, limp, onIsland), set by Player each frame
  eat: null, // () => bool: the bird is caught (true if it was): it goes limp in the jaws and respawns later, set by Player
  // Where the bird is held while a crocodile carries it off (set by the crocodile every frame while active):
  // the bird's middle, and its orientation.
  mouth: { active: false, pos: null, quat: null },
  // Each crocodile's body, for the bird to bump into or stand on (set by the crocodiles every frame):
  // its cross-sections, snout to tail, each { p: middle, prev: last frame's, hw, hh: half-width and -height }.
  backs: [],
  riding: null, // the crocodile the bird is standing on, if any (set by Player)
  paused: true, // the game is paused (set by Player each frame): the crocodiles hold still too
  hawkNear: 0, // 0–1: how close the hawk's chase has come (the screen's edges darken with it), set by the hawk
  hawkEdge: { x: 0, y: 0, a: 0 }, // the hawk off the screen: the way to it across the screen (unit), and how much of a threat (0–1)
};
