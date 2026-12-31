// Turning sheets over
import {
  announceOn,
  clippedUnit,
  deskStore,
  frameOf,
  sizeOf,
  still,
} from "./deskUnits";
import { aimRayShadowsWithin, lightingTransform, toScreen } from "./rayShadow";

/** Turning a clipped stack over. When the map flips, everything clipped to it
 * turns over with it about the same axis: each sheet is reflected across the
 * map's flip axis (animated as a turn, in step with the map's own angle), its
 * back comes up, and the stack's order reverses at the half-turn. A sheet left
 * face-down after unclipping turns over on its own when clicked.
 *
 * Each sheet keeps a `transform` in its own centred coordinates; drag
 * positions (`translate`) and authored tilt (`rotate`) are untouched. */
type Turn = { m: number[]; back: boolean };

type Member = {
  item: HTMLElement;
  from: DOMMatrix;
  frame: DOMMatrix;
  back: boolean;
};

type Vec = { x: number; y: number };

export function initializeTurnover(canvas: HTMLElement) {
  const store = deskStore<Record<string, Turn>>(canvas, "turns");
  let turns: Record<string, Turn> = {};
  const turning = new Set<HTMLElement>();

  /** Centred local px → screen px, for the item as currently drawn. */
  const centredFrame = (item: HTMLElement) => {
    const [w, h] = sizeOf(item);
    return frameOf(item).translate(w / 2, h / 2);
  };

  const turnOf = (item: HTMLElement) => {
    const value = item.style.transform;
    return value && value !== "none" ? new DOMMatrix(value) : new DOMMatrix();
  };

  /** A sheet's back: its own paper (colour, torn edge, grain), without the print. */
  const ensureBack = (item: HTMLElement) => {
    if (item.querySelector("[data-turn-back]")) return;
    const surface = item.querySelector<HTMLElement>("[data-clip-surface]");

    const backing = surface?.querySelector<HTMLElement>(
      ":scope > [data-paper-backing]",
    );

    if (!surface || !backing) return;
    const back = backing.cloneNode(true) as HTMLElement;
    back.removeAttribute("data-paper-backing");
    back.removeAttribute("data-ray-caster");
    back.dataset.turnBack = "";
    back.classList.remove("pointer-events-none");
    backing.after(back);
  };

  const showBack = (item: HTMLElement, back: boolean) => {
    if (back) {
      ensureBack(item);
      item.dataset.turnedOver = "true";
    } else delete item.dataset.turnedOver;
  };

  const record = (item: HTMLElement) => {
    const m = turnOf(item),
      [w, h] = sizeOf(item);

    const back = item.dataset.turnedOver === "true";

    // Turned and turned back lands where it began; drop measurement rounding.
    const identity =
      [m.a - 1, m.b, m.c, m.d - 1].every((v) => Math.abs(v) < 2e-3) &&
      Math.hypot(m.e, m.f) < 0.5;

    if (identity && !back) {
      item.style.removeProperty("transform");
      delete turns[item.dataset.movableId!];
    } else
      turns[item.dataset.movableId!] = {
        m: [m.a, m.b, m.c, m.d, m.e / w, m.f / h],
        back,
      };
  };

  const restore = () => {
    for (const item of canvas.querySelectorAll<HTMLElement>(
      "[data-movable-item]",
    )) {
      const turn = turns[item.dataset.movableId!];

      if (!turn) {
        item.style.removeProperty("transform");
        showBack(item, false);
        continue;
      }

      const [a, b, c, d, e, f] = turn.m;
      const [w, h] = sizeOf(item);

      item.style.transform = new DOMMatrix([
        a!,
        b!,
        c!,
        d!,
        e! * w,
        f! * h,
      ]).toString();

      showBack(item, turn.back);
    }
  };

  const data = store.load();

  if (data && typeof data === "object")
    for (const [id, turn] of Object.entries(data)) {
      if (
        Array.isArray(turn?.m) &&
        turn.m.length === 6 &&
        turn.m.every(Number.isFinite) &&
        typeof turn.back === "boolean"
      )
        turns[id] = turn;
    }

  restore();

  // Let clips re-seat on top of restored stacks once the layout has settled.
  requestAnimationFrame(() =>
    canvas.dispatchEvent(new CustomEvent("desk:settled")),
  );

  /** Turn `members` over about the screen line through `point` along `axis`,
   * as a real 3D turn seen with `perspective` px of depth (as the map is).
   * `progress()` gives the signed turn angle so far in radians (0 → ±π), or
   * null when done. */
  function turnOver(
    members: HTMLElement[],
    stack: HTMLElement[],
    point: Vec,
    axis: Vec,
    perspective: number,
    progress: () => number | null,
  ) {
    const length = Math.hypot(axis.x, axis.y) || 1;

    const d = { x: axis.x / length, y: axis.y / length },
      n = { x: -d.y, y: d.x };

    const state: Member[] = members.map((item) => ({
      item,
      from: turnOf(item),
      frame: centredFrame(item),
      back: item.dataset.turnedOver === "true",
    }));

    // Still at rest: hardware riding the stack can plan its hand-over now.
    canvas.dispatchEvent(
      new CustomEvent("desk:turn-start", { detail: { stack, point, axis } }),
    );

    members.forEach((item) => {
      turning.add(item);
      item.dataset.turning = "";
    });

    let under = false;

    const about = (m: DOMMatrix) =>
      new DOMMatrix()
        .translate(point.x, point.y)
        .multiply(m)
        .translate(-point.x, -point.y);

    // At rest, a half-turn about an in-plane axis is an exact mirror across it.
    const mirror = about(
      new DOMMatrix([
        1 - 2 * n.x * n.x,
        -2 * n.x * n.y,
        -2 * n.x * n.y,
        1 - 2 * n.y * n.y,
        0,
        0,
      ]),
    );

    const depth = new DOMMatrix([
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      1,
      -1 / perspective,
      0,
      0,
      0,
      1,
    ]);

    const spin = (angle: number) =>
      new DOMMatrix().rotateAxisAngle(d.x, d.y, 0, (angle * 180) / Math.PI);

    const turned = (angle: number) => about(depth.multiply(spin(angle)));

    const step = () => {
      const angle = progress();
      const cos = angle === null ? (under ? -1 : 1) : Math.cos(angle);

      canvas.dispatchEvent(
        new CustomEvent("desk:turn-progress", { detail: { cos } }),
      );

      const screen =
        angle === null ? (under ? mirror : new DOMMatrix()) : turned(angle);

      // In each sheet's own frame: X = X0 · A⁻¹ · S · A (A its frame on screen).
      const lit = angle === null ? null : about(spin(angle));

      for (const { item, from, frame, back } of state) {
        item.style.transform = from
          .multiply(frame.inverse().multiply(screen).multiply(frame))
          .toString();

        if (lit)
          lightingTransform.set(
            item,
            from.multiply(frame.inverse().multiply(lit).multiply(frame)),
          );
        else lightingTransform.delete(item);

        showBack(item, back !== cos < 0);
      }

      // Shadows on a turning sheet follow the light every frame, from whichever
      // side faces up, so they arrive at their resting aim without a snap.
      for (const { item } of state) aimRayShadowsWithin(item, true);

      if (cos < 0 !== under) {
        under = cos < 0;

        // Turned over, the bottom sheet comes up on top.
        const order = [...stack]
          .sort(
            (a, b) =>
              Number(getComputedStyle(a).zIndex) -
              Number(getComputedStyle(b).zIndex),
          )
          .reverse();

        canvas.dispatchEvent(
          new CustomEvent("desk:restack", { detail: order }),
        );
      }

      if (angle !== null) {
        requestAnimationFrame(step);
        return;
      }

      members.forEach((item) => {
        turning.delete(item);
        delete item.dataset.turning;
        aimRayShadowsWithin(item);
        record(item);
      });

      store.save(turns);
      canvas.dispatchEvent(new CustomEvent("desk:settled"));
    };

    step();
  }

  // The map turns about its own vertical centre line; whatever is clipped to it turns with it.
  canvas.addEventListener("desk:flip", (event) => {
    const sheet = event.target instanceof HTMLElement ? event.target : null;
    const item = sheet?.closest<HTMLElement>("[data-movable-item]");
    const rotator = sheet?.querySelector<HTMLElement>("[data-map-rotator]");
    if (!item || !rotator) return;
    const stack = clippedUnit(canvas, item);

    const members = stack.filter(
      (member) => member !== item && !turning.has(member),
    );

    if (!members.length) return;
    const rect = rotator.getBoundingClientRect();
    const m = toScreen(rotator);

    // The map's own rotateY angle, about its local vertical (its screen axis below).
    const angleOf = () => {
      const r = new DOMMatrix(getComputedStyle(rotator).transform);
      return Math.atan2(-r.m13, r.m11);
    };

    const start = angleOf();

    const depth =
      parseFloat(getComputedStyle(rotator.parentElement!).perspective) || 1400;

    // The map's transition starts after this event: follow it once it runs
    // (or, with reduced motion, as soon as the map has simply turned).
    let settled = false,
      seen = false,
      frames = 0;

    turnOver(
      members,
      stack,
      { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
      { x: m.m21, y: m.m22 },
      depth,
      () => {
        if (settled) return null;
        let angle = angleOf() - start;
        angle = Math.atan2(Math.sin(angle), Math.cos(angle));

        const running = rotator
          .getAnimations()
          .some((animation) => animation.playState === "running");

        seen ||= running;

        if (!running && (seen || ++frames > 2 || Math.cos(angle) < 0)) {
          settled = true;
          return Math.cos(angle) < 0 ? Math.PI : 0;
        }

        return angle;
      },
    );
  });

  // A sheet's back is plain paper: never follow its link. Clicking it turns
  // the stack back over: with the map if clipped to one, else on its own axis.
  canvas.addEventListener("click", (event) => {
    const back =
      event.target instanceof Element
        ? event.target.closest("[data-turn-back]")
        : null;

    const item = back?.closest<HTMLElement>("[data-movable-item]");
    if (!item) return;
    event.preventDefault();
    if (turning.has(item)) return;
    const stack = clippedUnit(canvas, item);

    // Held down by a fridge magnet: the stack can't be turned over.
    if (stack.some((member) => member.dataset.pinned === "true")) {
      announceOn(
        canvas,
        `${item.getAttribute("aria-label")} is held down by a magnet. Lift the magnet off to turn it over.`,
      );

      return;
    }

    const flip = stack
      .map((member) => member.querySelector<HTMLElement>("[data-map-flip]"))
      .find(Boolean);

    if (flip) {
      flip.click();
      return;
    }

    const frame = centredFrame(item);

    const centre = frame.transformPoint(new DOMPoint(0, 0)),
      up = frame.transformPoint(new DOMPoint(0, 1));

    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

    const begin = performance.now(),
      duration = reduced ? 0 : 700;

    const ease = (t: number) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    let done = false;

    turnOver(
      stack,
      stack,
      centre,
      { x: up.x - centre.x, y: up.y - centre.y },
      1400,
      () => {
        if (done) return null;
        const t = duration ? (performance.now() - begin) / duration : 1;

        if (t >= 1) {
          done = true;
          return Math.PI;
        }

        return Math.PI * ease(t);
      },
    );
  });

  canvas.addEventListener("desk:reset", () => {
    turns = {};

    store.clear();

    restore();
    canvas.dispatchEvent(new CustomEvent("desk:settled"));
  });

  window.addEventListener("resize", restore);
}

// Reading a sheet up close
/** Click a document on the desk to bring it up close: it glides to the
 * middle of the screen, straightens and grows to a comfortable reading size
 * over a faint veil. Click it, click the veil or press Escape to put it back
 * exactly where it lay. (Like picking a sheet up off a desk to read it.)
 *
 * Not for everything: the map flips on click and the folder opens, so they
 * keep those; hardware (pens, the breadboard, clips, magnets, wires) isn't a
 * document. A drag never counts as a click (movableDesk swallows those). Links
 * and buttons inside a sheet still work, open or not. */
const skip =
  "[data-map-sheet], [data-work-folder], [data-pen], [data-breadboard]";
const interactive =
  "a, button, input, textarea, select, summary, [data-gem-clip], [data-desk-magnet], [data-turn-back]";

const DURATION = 420;
const EASE = "cubic-bezier(.2,.75,.25,1)";

export function initializeDeskFocus(canvas: HTMLElement) {
  const veil = document.createElement("div");
  veil.setAttribute("aria-hidden", "true");
  Object.assign(veil.style, {
    position: "fixed",
    inset: "0",
    zIndex: "2147483000",
    background: "rgb(10 10 10 / .55)",
    opacity: "0",
    pointerEvents: "none",
  });
  // Inside the desk (its own stacking context), just under the open sheet.
  canvas.append(veil);

  let open: {
    item: HTMLElement;
    transform: string;
    z: string;
    release: () => void;
  } | null = null;
  let busy = false;
  let timer = 0;

  const announce = (text: string) => announceOn(canvas, text);

  /** How the next move goes, and how long it takes: with reduced motion, at once. */
  const pace = (item: HTMLElement) => {
    const duration = still() ? 0 : DURATION;
    item.style.transition = `transform ${duration}ms ${EASE}`;
    veil.style.transition = `opacity ${duration}ms ease`;
    return duration;
  };

  /** The sheet that is read. One out of the folder travels in a frame as big as
   * the folder's leaf. */
  const bodyOf = (item: HTMLElement) =>
    item.querySelector<HTMLElement>(
      ":scope[data-sheet-frame] > [data-folder-sheet]",
    ) ?? item;

  /** Keeps the keyboard and screen readers to an open sheet. Returns what lets
   * them out again, back to where they were. */
  const hold = (item: HTMLElement) => {
    const sheet = bodyOf(item);
    const before = document.activeElement;
    const undo: (() => void)[] = [];

    const silence = (element: HTMLElement) => {
      if (element.inert) return;
      element.inert = true;
      undo.push(() => (element.inert = false));
    };

    const swap = (element: Element, name: string, value: string) => {
      const old = element.getAttribute(name);
      element.setAttribute(name, value);
      undo.push(() =>
        old === null
          ? element.removeAttribute(name)
          : element.setAttribute(name, old),
      );
    };

    // Everything beside it, all the way up; the desk still announces.
    for (
      let inside: HTMLElement = item;
      inside.parentElement && inside !== document.body;
      inside = inside.parentElement
    )
      for (const other of inside.parentElement.children)
        if (
          other instanceof HTMLElement &&
          other !== inside &&
          other !== veil &&
          !other.matches("[data-desk-announcement]")
        )
          silence(other);

    // Clips and wires are SVG, which can't be inert; those on the sheet, and
    // its magnets, stay where they are while it is read.
    for (const piece of canvas.querySelectorAll(
      "svg[tabindex], svg [tabindex], [data-desk-magnet]",
    )) {
      swap(piece, "tabindex", "-1");
      swap(piece, "aria-hidden", "true");
    }

    const toggle = sheet.querySelector<HTMLElement>("[data-sheet-toggle]");
    if (toggle) silence(toggle);
    sheet.focus({ preventScroll: true });

    return () => {
      for (const step of undo.reverse()) step();
      if (before instanceof HTMLElement && before !== document.body)
        before.focus({ preventScroll: true });
    };
  };

  /** The extra transform that centres the item, upright, at reading size. */
  const lift = (item: HTMLElement) => {
    const turn = parseFloat(getComputedStyle(item).rotate) || 0;
    const body = bodyOf(item);
    const r = body.getBoundingClientRect();
    // Sheets printed sideways (the business card) opt in to turning further
    // so their print reads level; the fit then uses the turned dimensions.
    const extra = parseFloat(
      item.querySelector<HTMLElement>("[data-focus-turn]")?.dataset.focusTurn ??
        "0",
    );
    const sideways = Math.abs(extra) % 180 === 90;
    const w = sideways ? body.offsetHeight : body.offsetWidth,
      h = sideways ? body.offsetWidth : body.offsetHeight;

    // Fit the upright item in most of the viewport, no smaller than it is,
    // no more than 4× (a small card grows to readable size).
    const scale = Math.max(
      1,
      Math.min(4, (innerWidth * 0.82) / w, (innerHeight * 0.86) / h),
    );

    const dx = innerWidth / 2 - (r.x + r.width / 2),
      dy = innerHeight / 2 - (r.y + r.height / 2);

    // Applied before its own translate/rotate (the transform property comes
    // last in CSS), so undo its turn here and move in screen axes.
    const a = (-turn * Math.PI) / 180;
    const lx = dx * Math.cos(a) - dy * Math.sin(a),
      ly = dx * Math.sin(a) + dy * Math.cos(a);

    return `translate(${lx}px, ${ly}px) rotate(${-turn + extra}deg) scale(${scale})`;
  };

  const show = (item: HTMLElement) => {
    if (busy || open || item.dataset.turning !== undefined) return;
    busy = true;

    open = {
      item,
      transform: item.style.transform,
      z: item.style.zIndex,
      release: hold(item),
    };
    item.dataset.focused = "true";
    // Up close nothing casts or dents (see globals.css, deskBumps).
    canvas.dataset.deskFocused = "";
    item.style.zIndex = "2147483001";
    const duration = pace(item);
    item.style.transform = `${lift(item)} ${open.transform}`.trim();

    veil.style.pointerEvents = "auto";
    veil.style.opacity = "1";

    timer = window.setTimeout(() => (busy = false), duration);
    announce(
      `${bodyOf(item).getAttribute("aria-label") ?? "Document"} brought up close. Escape to put it back.`,
    );
  };

  /** Back exactly as it lay, at once. */
  const putDown = () => {
    if (!open) return;
    clearTimeout(timer);

    const { item, transform, z, release } = open;
    open = null;
    busy = false;
    item.style.removeProperty("transition");
    item.style.transform = transform;
    item.style.zIndex = z;
    delete item.dataset.focused;
    delete canvas.dataset.deskFocused;
    veil.style.opacity = "0";
    veil.style.pointerEvents = "none";
    release();
    // Dents were not tracked while it was up: work out what lies over what
    // again, now that everything is back where it was.
    canvas.dispatchEvent(new CustomEvent("desk:layout-changed"));
  };

  const hide = () => {
    if (busy || !open) return;
    busy = true;

    const duration = pace(open.item);
    open.item.style.transform = open.transform;
    veil.style.opacity = "0";
    veil.style.pointerEvents = "none";

    timer = window.setTimeout(putDown, duration);
  };

  // Captured, so the sheet is down before anything else on the desk resets:
  // they measure where things lie, and give it its first place and layer.
  canvas.addEventListener("desk:reset", putDown, { capture: true });

  canvas.addEventListener("click", (event) => {
    if (event.defaultPrevented) return;
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest(interactive)) return;

    // A sheet still in the journal pocket doesn't zoom; only once taken out.
    if (target.closest("[data-pocket-sheet]:not([data-out])")) return;
    // Likewise a sheet still lying in the folder's leaf.
    if (target.closest("[data-folder-sheet]:not([data-out])")) return;

    const item = target.closest<HTMLElement>(
      "[data-movable-item], [data-pocket-sheet], [data-sheet-frame]",
    );

    if (open) {
      // A link inside the open sheet goes through; anything else puts it back.
      event.preventDefault();
      hide();
      return;
    }

    if (!item || item.querySelector(skip) || item.dataset.turnedOver) return;
    show(item);
  });

  veil.addEventListener("click", hide);

  // Enter on a focused document opens it (Escape closes), or turns it face-up.
  canvas.addEventListener("keydown", (event) => {
    const item = event.target as HTMLElement;

    if (
      event.key === "Enter" &&
      !open &&
      item.matches?.("[data-movable-item]") &&
      !item.querySelector(skip)
    ) {
      event.preventDefault();

      if (item.dataset.turnedOver)
        item.querySelector<HTMLElement>("[data-turn-back]")?.click();
      else show(item);
    }

    // Space on the button of a sheet taken out of the folder or its pocket;
    // Enter puts those back (deskSheets.ts).
    if (event.key === " " && !open && item.matches?.("[data-out] > button")) {
      event.preventDefault();
      show(
        item.closest<HTMLElement>("[data-sheet-frame], [data-pocket-sheet]")!,
      );
    }
  });

  window.addEventListener("keydown", (event) => {
    if (!open || event.defaultPrevented) return;

    // Space would scroll the page away from under it.
    if (event.key === "Escape" || event.key === " ") {
      event.preventDefault();
      if (!event.repeat) hide();
    }
  });

  // Scrolling or resizing while open: put it back (its place has moved).
  window.addEventListener("resize", hide);
  window.addEventListener("scroll", () => open && hide(), { passive: true });
}
