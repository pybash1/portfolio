import {
  announceOn,
  arrowKeys,
  clamp,
  cornersOf,
  deskStore,
  scrollNearEdges,
} from "./deskUnits";

/** Small hardware that is picked up and put down by hand: paper clips
 * (paperClips.ts) and fridge magnets (deskMagnets.ts). Here is what they share:
 * dragging, the keyboard, cancelling, saving, and holding sheets together.
 * Each kind says what it goes on, how it sits there and what it holds. */
type Hardware = HTMLElement | SVGSVGElement;

/** Where a piece rests: on a paper (by stable key), or loose on the desk. x/y
 * are fractions of what it is on. */
// `binds`: other desk items it holds, carried as one unit.
// `z`: the desk layer of a piece lying loose (it stacks like a sheet put down).
export type Placement = {
  surface: string | null;
  x: number;
  y: number;
  binds?: string[];
  z?: number;
};

// What a piece's element says about it, besides its place and style.
const states = [
  "binds",
  "bindHome",
  "deskLayer",
  "mounted",
  "stackView",
] as const;

type Snapshot = {
  parent: Node;
  next: Node | null;
  classes: string;
  style: string | null;
  states: (string | undefined)[];
};

export type Piece<E extends Hardware> = {
  element: E;
  key: string;
  initial: Snapshot;
};

type Kind<E extends Hardware, P extends Placement> = {
  /** What its parts are saved under. */
  store: string;
  selector: string;
  key: (element: Element) => string;
  /** As announced: "`name` `put` `on` …, `holding` it together with …". */
  name: string;
  put: string;
  on: string;
  holding: string;
  /** What it can go on, and the key each is saved by. */
  surfaces: Map<HTMLElement, string>;
  /** What a placement has besides the shared fields, lying loose. */
  loose: Omit<P, keyof Placement>;
  /** Are a saved placement's own fields sound? */
  valid: (placement: P) => boolean;
  /** Where it would go, let go at a screen point; null for loose on the desk. */
  targetAt: (x: number, y: number) => P | null;
  /** The point it is held by, below its top; its middle when left out. */
  grip?: number;
  /** Its own size and classes, in place of how it was authored. */
  prepare: (element: E) => void;
  /** Can it go there? May settle the placement onto the surface's real edge. */
  fits?: (surface: HTMLElement, placement: P) => boolean;
  /** The part of a surface it sits in. */
  mount?: (surface: HTMLElement, placement: P) => HTMLElement;
  /** Dresses it for where it now is: put down, or in the hand. */
  dress?: (
    element: E,
    at: "carried" | { surface: HTMLElement | undefined; placement: P },
  ) => void;
  /** Its states were put back as they were. */
  restored?: (element: E) => void;
  /** Casts its shadow for where it is. */
  aim: (element: E, carried: boolean) => void;
  /** The sheets it holds where it was just put down. */
  held: (element: E, surface: HTMLElement, placement: P) => string[];
  /** After it was put down and saved. */
  dropped?: () => void;
  /** After all were put back as authored. */
  reset?: () => void;
};

/** Stable keys: the item an element belongs to, and its place among its kind. */
export function hardwareKeys() {
  const counts = new Map<string, number>();

  return (element: Element, kind: string) => {
    const group = `${element.closest<HTMLElement>("[data-movable-id]")?.dataset.movableId ?? "desk"}:${kind}`;
    const index = counts.get(group) ?? 0;
    counts.set(group, index + 1);
    return `${group}:${index}`;
  };
}

/** A screen point as fractions of a surface along its own axes, and the
 * surface's size on screen. */
export function pointOn(surface: HTMLElement, x: number, y: number) {
  const [o, a, b] = cornersOf(surface);

  const ax = a.x - o.x,
    ay = a.y - o.y,
    bx = b.x - o.x,
    by = b.y - o.y,
    det = ax * by - ay * bx;

  if (Math.abs(det) < 1) return null;

  return {
    x: ((x - o.x) * by - (y - o.y) * bx) / det,
    y: (ax * (y - o.y) - ay * (x - o.x)) / det,
    w: Math.hypot(ax, ay),
    h: Math.hypot(bx, by),
  };
}

/** The other sheets lying at a screen point. The folder (it folds) is never
 * held, so it is left out. */
export const sheetsAt = (
  canvas: HTMLElement,
  home: HTMLElement,
  x: number,
  y: number,
) =>
  document.elementsFromPoint(x, y).flatMap((hit) => {
    if (hit.closest("[data-hardware]") || !hit.closest("[data-clip-surface]"))
      return [];

    const item = hit.closest<HTMLElement>("[data-movable-item]");

    return item &&
      item !== home &&
      item.closest("[data-desk-canvas]") === canvas &&
      !item.querySelector("[data-work-folder]")
      ? [item]
      : [];
  });

export function initializeHardware<E extends Hardware, P extends Placement>(
  canvas: HTMLElement,
  kind: Kind<E, P>,
) {
  const snapshot = (element: E): Snapshot => ({
    parent: element.parentNode!,
    next: element.nextSibling,
    classes: element.getAttribute("class") ?? "",
    style: element.getAttribute("style"),
    states: states.map((name) => element.dataset[name]),
  });

  const pieces: Piece<E>[] = [...canvas.querySelectorAll<E>(kind.selector)].map(
    (element) => ({
      element,
      key: kind.key(element),
      initial: snapshot(element),
    }),
  );

  const store = deskStore<Record<string, P>>(canvas, kind.store);
  const saved: Record<string, P> = {};
  let stopScrolling = () => {};

  let active: {
    piece: Piece<E>;
    before: Snapshot;
    pointer: number | null;
    x: number;
    y: number;
    startX: number;
    startY: number;
    started: boolean;
  } | null = null;

  const announce = (text: string) => announceOn(canvas, text);

  const holdsChanged = () =>
    canvas.dispatchEvent(new CustomEvent("desk:holds-changed"));

  const surfaceOf = (placement: P | null | undefined) =>
    [...kind.surfaces.keys()].find(
      (surface) => kind.surfaces.get(surface) === placement?.surface,
    );

  const setState = (
    element: E,
    name: (typeof states)[number],
    value: string | undefined,
  ) => {
    if (value === undefined) delete element.dataset[name];
    else element.dataset[name] = value;
  };

  /** Holds `ids` together with the item it is on. */
  const bind = (element: E, ids: string[] | undefined) => {
    const before = element.dataset.binds;
    const home = element.closest<HTMLElement>("[data-movable-item]")?.dataset
      .movableId;
    const holds = !!ids?.length && !!home;

    setState(element, "binds", holds ? ids.join(" ") : undefined);
    setState(element, "bindHome", holds ? home : undefined);

    // What it holds can pin a unit, or join a sheet to one: let the desk know.
    if (before !== element.dataset.binds) holdsChanged();
  };

  const restore = ({ element }: Piece<E>, before: Snapshot) => {
    const { binds } = element.dataset;

    before.parent.insertBefore(
      element,
      before.next?.parentNode === before.parent ? before.next : null,
    );

    element.setAttribute("class", before.classes);

    if (before.style === null) element.removeAttribute("style");
    else element.setAttribute("style", before.style);

    states.forEach((name, i) => setState(element, name, before.states[i]));
    kind.restored?.(element);
    if (binds !== element.dataset.binds) holdsChanged();
    kind.aim(element, false);
  };

  const place = ({ element }: Piece<E>, placement: P) => {
    const surface = surfaceOf(placement);
    if (placement.surface !== null && !surface) return false;
    if (surface && kind.fits?.(surface, placement) === false) return false;

    kind.prepare(element);

    (surface ? (kind.mount?.(surface, placement) ?? surface) : canvas).append(
      element,
    );

    element.style.left = `${placement.x * 100}%`;
    element.style.top = `${placement.y * 100}%`;

    // Loose on the desk, it has its own layer; mounted, it rides its sheet's.
    const layered = !surface && placement.z !== undefined;
    if (layered) element.style.zIndex = String(placement.z);
    else if (!surface) element.style.removeProperty("z-index");
    setState(element, "deskLayer", layered ? "" : undefined);

    bind(element, placement.binds);
    kind.dress?.(element, { surface, placement });
    kind.aim(element, false);
    return true;
  };

  // Saved: pieces go back where they were left.
  const data = store.load();

  if (data && typeof data === "object")
    for (const piece of pieces) {
      const p = data[piece.key];

      if (
        !p ||
        ![p.x, p.y].every(Number.isFinite) ||
        !(
          p.surface === null ||
          (typeof p.surface === "string" &&
            [p.x, p.y].every((v) => v >= -0.2 && v <= 1.2))
        ) ||
        !kind.valid(p)
      )
        continue;

      if (
        p.binds !== undefined &&
        !(
          Array.isArray(p.binds) &&
          p.binds.every((id) => typeof id === "string")
        )
      )
        delete p.binds;

      if (p.z !== undefined && !Number.isFinite(p.z)) delete p.z;
      if (place(piece, p)) saved[piece.key] = p;
    }

  // Picking up, moving, putting down
  /** Takes hold of a piece at a screen point: by `pointer`, or the keyboard. */
  const take = (
    piece: Piece<E>,
    pointer: number | null,
    x: number,
    y: number,
  ) => {
    active = {
      piece,
      before: snapshot(piece.element),
      pointer,
      x,
      y,
      startX: x,
      startY: y,
      started: false,
    };
  };

  function move(x: number, y: number) {
    if (!active) return;
    active.x = x;
    active.y = y;

    if (!active.started && Math.hypot(x - active.startX, y - active.startY) < 4)
      return;

    const { element } = active.piece;

    if (!active.started) {
      active.started = true;
      kind.prepare(element);
      document.body.append(element);

      Object.assign(element.style, {
        position: "fixed",
        zIndex: "2147483646",
        pointerEvents: "none",
        cursor: "grabbing",
      });

      // Lifting it off frees whatever it held, and unpins its sheet.
      bind(element, undefined);
      holdsChanged();
      kind.dress?.(element, "carried");
      kind.aim(element, true);

      if (active.pointer !== null) {
        element.setPointerCapture(active.pointer);
        stopScrolling = scrollNearEdges(
          () => active!.y,
          () => move(active!.x, active!.y),
        );
      }
    }

    element.style.left = `${x}px`;
    element.style.top = `${y}px`;
  }

  function finish(cancel = false) {
    if (!active) return;
    const { piece, before, pointer, started, x, y } = active;
    const { element } = piece;
    active = null;
    stopScrolling();

    if (pointer !== null && element.hasPointerCapture(pointer))
      element.releasePointerCapture(pointer);

    if (!started) return;

    if (cancel) {
      restore(piece, before);
      holdsChanged();
      announce(`${kind.name} move cancelled.`);
      return;
    }

    const rect = canvas.getBoundingClientRect();

    const placement =
      kind.targetAt(x, y) ??
      ({
        ...kind.loose,
        surface: null,
        // Anywhere, off the screen too.
        x: (x - rect.left) / rect.width,
        y: (y - rect.top) / rect.height,
      } as P);

    place(piece, placement);
    const surface = surfaceOf(placement);

    if (surface) {
      const held = kind.held(element, surface, placement);
      if (held.length) placement.binds = held;
      bind(element, placement.binds);
    }
    // Put down loose, it lies on top of what is there now, under what comes later.
    else {
      canvas.dispatchEvent(new CustomEvent("desk:lay", { detail: element }));
      placement.z = Number(element.style.zIndex);
    }

    saved[piece.key] = placement;
    store.save(saved);
    kind.dropped?.();

    const owner = surface?.closest<HTMLElement>("[data-movable-item]");

    if (owner)
      canvas.dispatchEvent(new CustomEvent("desk:raise", { detail: owner }));

    element.focus({ preventScroll: true });
    holdsChanged();

    const held = (placement.binds ?? [])
      .map((id) =>
        canvas
          .querySelector(`[data-movable-id="${id}"]`)
          ?.getAttribute("aria-label"),
      )
      .filter(Boolean);

    announce(
      owner
        ? `${kind.name} ${kind.put} ${kind.on} ${owner.getAttribute("aria-label")}${held.length ? `, ${kind.holding} it together with ${held.join(" and ")}` : ""}.`
        : surface
          ? `${kind.name} ${kind.put}.`
          : `${kind.name} left on the desk.`,
    );
  }

  const pieceAt = (target: EventTarget | null) =>
    pieces.find(({ element }) => element.contains(target as Node | null));

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      const piece = pieceAt(event.target);
      if (!piece || event.button !== 0 || !event.isPrimary) return;
      event.preventDefault();
      event.stopPropagation();
      if (active) finish(true);
      take(piece, event.pointerId, event.clientX, event.clientY);
    },
    true,
  );

  window.addEventListener(
    "pointermove",
    (event) => {
      if (active?.pointer !== event.pointerId) return;
      event.preventDefault();
      move(event.clientX, event.clientY);
    },
    { passive: false },
  );

  window.addEventListener("pointerup", (event) => {
    if (active?.pointer === event.pointerId) finish();
  });

  window.addEventListener("pointercancel", (event) => {
    if (active?.pointer === event.pointerId) finish(true);
  });

  window.addEventListener("blur", () => finish(true));
  window.addEventListener("resize", () => finish(true));

  // Picking one up must never flip a map, toggle a folder or follow a link.
  canvas.addEventListener(
    "click",
    (event) => {
      if (!pieceAt(event.target)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    },
    true,
  );

  canvas.addEventListener("dragstart", (event) => {
    if (pieceAt(event.target)) event.preventDefault();
  });

  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && active) {
        event.preventDefault();
        finish(true);
        return;
      }

      const piece = pieces.find(({ element }) => element === event.target);
      if (!piece) return;

      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        event.stopPropagation();

        if (active) finish();
        else {
          const rect = piece.element.getBoundingClientRect();

          const x = rect.x + rect.width / 2,
            y = rect.y + (kind.grip ?? rect.height / 2);

          take(piece, null, x, y);
          move(x + 5, y);
          piece.element.focus({ preventScroll: true });

          announce(
            `${kind.name} picked up. Use arrow keys, then Enter to put down; Escape to cancel.`,
          );
        }
      } else if (active?.piece === piece && active.pointer === null) {
        const delta = arrowKeys[event.key];

        if (!delta) return;
        event.preventDefault();
        event.stopPropagation();
        const step = event.shiftKey ? 40 : 10;
        const desk = canvas.getBoundingClientRect();

        // No further than the edge of the desk, to stay in reach.
        move(
          clamp(active.x + delta[0] * step, desk.left, desk.right),
          clamp(active.y + delta[1] * step, desk.top, desk.bottom),
        );
      }
    },
    true,
  );

  canvas.addEventListener("desk:reset", () => {
    finish(true);
    pieces.forEach((piece) => restore(piece, piece.initial));
    for (const key of Object.keys(saved)) delete saved[key];
    kind.reset?.();
    store.clear();
  });

  return {
    pieces,
    /** Where each piece that was moved is, by its key. */
    saved,
    place,
    restore,
    bind,
    surfaceOf,
    holdsChanged,
    carrying: (piece: Piece<E>) => active?.piece === piece,
  };
}
