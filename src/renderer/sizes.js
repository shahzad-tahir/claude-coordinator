// Widths of the side menu and the right panel. Null means the standard width.
export const SIDE = { min: 170, max: 340, std: 212 }, PANEL = { min: 300, std: { co: 330, chat: 372, thread: 450 } };
const MIDDLE = 560, GAPS = 40, clamp = (x, a, b) => Math.round(Math.min(Math.max(x, a), Math.max(a, b)));

// The middle part keeps its room first, so a saved width can be smaller on a small window.
export function sizes({ side, panel, kind = 'chat', win, open }) {
  const s = clamp(side ?? SIDE.std, SIDE.min, Math.min(SIDE.max, win - GAPS - MIDDLE - (open ? PANEL.min : 0))), max = Math.max(PANEL.min, win - s - GAPS - MIDDLE);
  return { side: s, panel: clamp(panel ?? PANEL.std[kind], PANEL.min, max), panelMax: max, sideMax: SIDE.max };
}
