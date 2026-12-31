import { setRayShadowHeight } from "./rayShadow";

// Clipped units
/** Desk items held together by paper clips or fridge magnets: hardware mounted
 * on an item lists the other items it holds (`data-binds`). Followed transitively. */
export function clippedUnit(canvas: HTMLElement, item: HTMLElement) {
  const items = [
    ...canvas.querySelectorAll<HTMLElement>("[data-movable-item]"),
  ];

  const byId = new Map(items.map((item) => [item.dataset.movableId!, item]));
  const links = new Map<HTMLElement, Set<HTMLElement>>();

  const link = (a: HTMLElement, b: HTMLElement) => {
    for (const [from, to] of [
      [a, b],
      [b, a],
    ] as const) {
      if (!links.has(from)) links.set(from, new Set());
      links.get(from)!.add(to);
    }
  };

  canvas
    .querySelectorAll<HTMLElement | SVGElement>(
      "[data-gem-clip][data-binds], [data-desk-magnet][data-binds]",
    )
    .forEach((clip) => {
      // A clip re-seated on top of its stack still belongs to its home sheet.
      const owner =
        (clip.dataset.bindHome && byId.get(clip.dataset.bindHome)) ||
        clip.closest<HTMLElement>("[data-movable-item]");

      if (!owner || !byId.has(owner.dataset.movableId!)) return;

      for (const id of clip.dataset.binds!.split(" ")) {
        const other = byId.get(id);
        if (other && other !== owner) link(owner, other);
      }
    });

  const unit = new Set([item]);

  for (const member of unit)
    for (const next of links.get(member) ?? []) unit.add(next);

  return [...unit];
}

// Measuring
export type Vec = { x: number; y: number };

const probes = new WeakMap<HTMLElement, HTMLElement[]>();

/** Zero-sized probes at an element's top left, top right and bottom left. */
export function cornerProbes(host: HTMLElement) {
  let points = probes.get(host);

  if (!points) {
    points = [
      [0, 0],
      [100, 0],
      [0, 100],
    ].map(([x, y]) => {
      const point = document.createElement("span");
      point.setAttribute("aria-hidden", "true");

      Object.assign(point.style, {
        position: "absolute",
        left: `${x}%`,
        top: `${y}%`,
        width: "0",
        height: "0",
        pointerEvents: "none",
      });

      host.append(point);
      return point;
    });

    probes.set(host, points);
  }

  return points;
}

/** Those corners on screen, true even when it is rotated or mirrored. */
export const cornersOf = (host: HTMLElement) =>
  cornerProbes(host).map((point) => point.getBoundingClientRect()) as [
    DOMRect,
    DOMRect,
    DOMRect,
  ];

/** Exact layout size: offsetWidth rounds to whole pixels and skews the frame. */
export const sizeOf = (host: HTMLElement) => {
  const style = getComputedStyle(host);
  return [parseFloat(style.width) || 1, parseFloat(style.height) || 1] as const;
};

/** An element's local px → screen px, as it is drawn now. */
export function frameOf(host: HTMLElement) {
  const [o, a, b] = cornersOf(host);
  const [w, h] = sizeOf(host);

  return new DOMMatrix([
    (a.x - o.x) / w,
    (a.y - o.y) / w,
    (b.x - o.x) / h,
    (b.y - o.y) / h,
    o.x,
    o.y,
  ]);
}

export const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

// Moving
/** The way each arrow key moves things. */
export const arrowKeys: Record<string, readonly [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** While something is held, scrolls the page whenever it is near the top or
 * bottom edge, faster the closer it is. `heldAt` gives its place down the
 * screen; `scrolled` is called each time the page has moved under it. Returns
 * a function that stops it. */
export function scrollNearEdges(heldAt: () => number, scrolled: () => void) {
  const edge = 64;
  let last = performance.now();
  /** Distance too small to scroll yet: pages move by whole pixels. */
  let owed = 0;

  const step = (now: number) => {
    frame = requestAnimationFrame(step);
    // After a stall it carries on from where it was, without a jump.
    const elapsed = Math.min(50, Math.max(0, now - last));
    last = now;
    const y = heldAt();
    const past = y < edge ? y - edge : Math.max(0, y - innerHeight + edge);

    if (!past) {
      owed = 0;
      return;
    }

    // Up to 1080px a second.
    owed += Math.max(-1.08, Math.min(1.08, past * 0.012)) * elapsed;
    const whole = Math.trunc(owed);
    owed -= whole;
    const before = scrollY;
    if (whole) window.scrollBy(0, whole);
    if (scrollY !== before) scrolled();
  };

  let frame = requestAnimationFrame(step);
  return () => cancelAnimationFrame(frame);
}

// Swinging

/** A sheet dragged by one point: its turn so far (radians) and its motion. */
export type Swing = {
  turn: number;
  spin: number;
  velocity: Vec;
  pointer: Vec;
  time: number;
  size: number;
  heft: number;
};

export const still = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

export const turned = (v: Vec, angle: number) => ({
  x: v.x * Math.cos(angle) - v.y * Math.sin(angle),
  y: v.x * Math.sin(angle) + v.y * Math.cos(angle),
});

export const startSwing = (grab: Vec, size: number, heft = 1): Swing => ({
  turn: 0,
  spin: 0,
  velocity: { x: 0, y: 0 },
  pointer: grab,
  time: performance.now(),
  size,
  heft,
});

/** Dragged by one point against the desk's friction, a sheet swings round
 * that point until its middle trails behind the motion: it turns at a rate
 * set by how far off-centre it is held and how fast it is pulled
 * (ω ∝ d × −v / (|d|² + L²), d from the grab point to the middle). Held at
 * its middle it just slides. `centre` is the middle from the grab point, as
 * it was picked up. */
export function pullSwing(swing: Swing, grab: Vec, centre: Vec) {
  const now = performance.now(),
    dt = Math.min(0.05, (now - swing.time) / 1000);

  if (dt <= 0) return;
  swing.time = now;
  const blend = 1 - Math.exp(-dt * 25);

  swing.velocity = {
    x:
      swing.velocity.x +
      ((grab.x - swing.pointer.x) / dt - swing.velocity.x) * blend,
    y:
      swing.velocity.y +
      ((grab.y - swing.pointer.y) / dt - swing.velocity.y) * blend,
  };

  swing.pointer = grab;
  if (still()) return;

  const d = turned(centre, swing.turn),
    v = swing.velocity,
    reach = swing.size * 0.45;

  swing.spin = Math.max(
    -5,
    Math.min(
      5,
      (swing.heft * (d.x * -v.y - d.y * -v.x)) /
        (d.x * d.x + d.y * d.y + reach * reach),
    ),
  );

  swing.turn += swing.spin * dt;
}

/** What is left of the motion on letting go, no faster than `limit` (px/s). */
export function releaseSwing(swing: Swing, limit: number) {
  const idle = Math.max(0, performance.now() - swing.time);
  const release = Math.exp(-Math.max(0, idle - 40) / 35);
  const speed = Math.hypot(swing.velocity.x, swing.velocity.y) * release;
  const cap = Math.min(1, limit / (speed || 1));

  return {
    velocity: {
      x: swing.velocity.x * release * cap,
      y: swing.velocity.y * release * cap,
    },
    spin: swing.spin * 0.6,
  };
}

// Lifting
/** How far a picked-up sheet rises (px) and how far it tips up toward the hand. */
export const liftHeight = 18;
const liftTilt = 4;

export type LiftShadow = {
  filter: SVGFilterElement;
  height: number;
  caster: Element;
};

/** The casters' own shadows, at the height they rest. */
export const liftShadows = (canvas: HTMLElement, casters: HTMLElement[]) =>
  casters.flatMap((caster): LiftShadow[] => {
    const filter = canvas.querySelector<SVGFilterElement>(
      `filter[id="${caster.dataset.rayCaster}"]`,
    );

    return filter
      ? [{ filter, height: Number(filter.dataset.height ?? 8), caster }]
      : [];
  });

/** Casts them from `lift` (0 → 1) of the way up: wider and softer. */
export const raiseShadows = (shadows: LiftShadow[], lift: number) => {
  for (const { filter, height, caster } of shadows)
    setRayShadowHeight(filter, height + liftHeight * lift, caster);
};

/** The transform that tips an item up toward the hand, about the line through
 * its middle square to it. `hand` is where it is held, from the middle on
 * screen; `turn` is the item's own (radians). Null when held at its middle. */
export function tipUp(hand: Vec, turn: number, lift: number, stiffness = 1) {
  const g = turned(hand, -turn);
  const length = Math.hypot(g.x, g.y);
  if (length < 1) return null;
  return `perspective(1600px) rotate3d(${(g.y / length).toFixed(4)}, ${(-g.x / length).toFixed(4)}, 0, ${(stiffness * liftTilt * lift).toFixed(3)}deg)`;
}

// Seeded randomness
/** A number that is always the same for the same text. */
export function textHash(text: string) {
  let value = 2166136261;

  for (const char of text)
    value = Math.imul(value ^ char.charCodeAt(0), 16777619) >>> 0;

  return value;
}

/** Random numbers (0 → 1) that always run the same for the same text. */
export function seededRandom(text: string) {
  let value = textHash(text);

  return () => {
    value = (Math.imul(value, 1664525) + 1013904223) >>> 0;
    return value / 4294967296;
  };
}

// Saved state
/** One saved part of the desk (`name`, or its layout when left out), kept in the
 * visitor's browser. Without storage, or with a damaged save, it loads as null
 * and the desk stays as authored; everything still works, unsaved. */
export function deskStore<T>(canvas: HTMLElement, name?: string) {
  const key = [canvas.dataset.storageKey, name].filter(Boolean).join(":");

  const attempt = <R>(action: () => R) => {
    try {
      return action();
    } catch {
      return null;
    }
  };

  return {
    load: () =>
      attempt(
        () => JSON.parse(localStorage.getItem(key) ?? "null") as T | null,
      ),
    save: (value: T) =>
      attempt(() => localStorage.setItem(key, JSON.stringify(value))),
    clear: () => attempt(() => localStorage.removeItem(key)),
  };
}

// Announcements
/** Says what happened on the desk to screen readers. */
export function announceOn(canvas: HTMLElement, text: string) {
  const live = canvas.querySelector("[data-desk-announcement]");
  if (live) live.textContent = text;
}
