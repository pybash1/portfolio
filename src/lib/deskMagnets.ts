import {
  hardwareKeys,
  initializeHardware,
  pointOn,
  sheetsAt,
  type Placement,
} from "./deskHardware";
import { aimMagnet, magnetCarried } from "./rayShadow";

/** Fridge magnets: how one sits on a sheet and what it holds down. Picking up,
 * putting down and saving are in deskHardware.ts. x/y are for its centre. */
// `face`: which of the surface's faces it is on.
type MagnetPlacement = Placement & { face: string };

// A magnet holds whichever face of a sheet it was put on, and turns with it:
// folder leaves and the map have two faces, each hidden when turned away.
const faces = [
  "[data-folder-inside]",
  "[data-folder-exterior]",
  "[data-map-front]",
  "[data-map-back]",
];

const placed =
  "pointer-events-auto absolute grid aspect-square cursor-grab touch-none select-none";

export function initializeMagnets(canvas: HTMLElement) {
  const key = hardwareKeys();
  const sizes = new Map<HTMLElement, number>();

  // The folder's hinge backing is not a sheet anything can be held to.
  const surfaces = new Map(
    [
      ...canvas.querySelectorAll<HTMLElement>(
        "[data-clip-surface]:not([data-folder-board])",
      ),
    ].map((surface) => [surface, key(surface, "sheet")]),
  );

  /** A magnet presses down on everything beneath it: its own sheet and every
   * sheet lying under its disc, which it holds together as one unit. A sheet
   * lying on top of the magnet is not held; the folder (it folds) never is. */
  const heldUnder = (element: HTMLElement) => {
    const home = element.closest<HTMLElement>("[data-movable-item]");
    if (!home || home.querySelector("[data-work-folder]")) return [];

    // On the hidden side of a face-down sheet, the magnet is underneath it and
    // presses on nothing below.
    if (
      getComputedStyle(element).visibility !== "visible" ||
      element.closest(
        '[data-map-sheet][data-facing="back"] [data-map-front], [data-map-sheet][data-facing="front"] [data-map-back]',
      )
    )
      return [];

    const r = element.getBoundingClientRect();

    const cx = r.x + r.width / 2,
      cy = r.y + r.height / 2,
      reach = element.offsetWidth * 0.35;

    const level = Number(getComputedStyle(home).zIndex) || 0;
    const ids = new Set<string>();

    for (let i = 0; i <= 8; i++) {
      const angle = (i * Math.PI) / 4,
        k = i === 8 ? 0 : reach;

      for (const item of sheetsAt(
        canvas,
        home,
        cx + Math.cos(angle) * k,
        cy + Math.sin(angle) * k,
      ))
        if ((Number(getComputedStyle(item).zIndex) || 0) < level)
          ids.add(item.dataset.movableId!);
    }

    return [...ids];
  };

  const mountOf = (surface: HTMLElement, face: string) =>
    (face && surface.querySelector<HTMLElement>(face)) || surface;

  /** The topmost sheet under a point, and which of its faces is showing there. */
  const targetAt = (x: number, y: number): MagnetPlacement | null => {
    const hit = document
      .elementsFromPoint(x, y)
      .find((hit) => !hit.closest("[data-hardware]"));

    const surface = hit?.closest<HTMLElement>("[data-clip-surface]");

    if (
      !hit ||
      !surface ||
      !surfaces.has(surface) ||
      // A face-down sheet's printed front is hidden; lay the magnet on top of it loose.
      hit.closest("[data-turn-back]") ||
      surface.closest('[data-work-folder][data-animating="true"]')
    )
      return null;

    const face =
      faces.find((face) => {
        const element = hit.closest(face);
        return element && surface.contains(element);
      }) ?? "";

    const local = pointOn(mountOf(surface, face), x, y);

    return (
      local && {
        surface: surfaces.get(surface)!,
        face,
        x: Math.max(0, Math.min(1, local.x)),
        y: Math.max(0, Math.min(1, local.y)),
      }
    );
  };

  const { pieces, saved, bind, holdsChanged } = initializeHardware<
    HTMLElement,
    MagnetPlacement
  >(canvas, {
    store: "magnets",
    selector: "[data-desk-magnet]",
    key: (element) => key(element, "magnet"),
    name: "Magnet",
    put: "placed",
    on: "on",
    holding: "holding",
    surfaces,
    loose: { face: "" },
    valid: ({ face }) => face === "" || faces.includes(face),
    targetAt,
    prepare: (element) => {
      // Keep the size it was authored at (photos and folders use different magnets).
      const size = sizes.get(element) ?? (element.offsetWidth || 44);
      sizes.set(element, size);
      element.setAttribute("class", placed);
      element.removeAttribute("style");

      Object.assign(element.style, {
        width: `${size}px`,
        translate: "-50% -50%",
        zIndex: "1000001",
      });
    },
    mount: (surface, { face }) => mountOf(surface, face),
    // Carried, the same ray-traced shadow is cast from higher up.
    aim: (element, carried) => {
      element.dataset.lift = String(carried ? magnetCarried : 0);
      aimMagnet(element);
    },
    held: heldUnder,
    reset: () =>
      requestAnimationFrame(() => {
        holdAuthored();
        holdsChanged();
      }),
  });

  // Magnets as authored (never moved) hold whatever lies under them once the
  // desk has laid out; on reset, the restored layout is judged afresh.
  const holdAuthored = () => {
    for (const { element, key } of pieces)
      if (!saved[key] && element.closest("[data-movable-item]"))
        bind(element, heldUnder(element));
  };

  canvas.addEventListener("desk:settled", holdAuthored, { once: true });
}
