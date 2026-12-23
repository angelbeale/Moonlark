// Which character the player is: the bird, or the wolf (C changes between them: Player.jsx).
export const PLAYER = { kind: 'bird' };
export function setPlayerKind(kind) {
  PLAYER.kind = kind;
  window.dispatchEvent(new CustomEvent('player-kind', { detail: kind }));
}
