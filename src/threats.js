// What can hurt the bird, and how it finds the bird: the player publishes its state here every
// frame, with a way to be eaten; the crocodiles (Crocodiles.jsx) read it.
export const THREAT = {
  player: null, // the player's state (pos, vel, under, broken, limp, onIsland), set by Player each frame
  eat: null, // (normal) => void: the bird is caught (it vanishes in feathers and respawns), set by Player
};
