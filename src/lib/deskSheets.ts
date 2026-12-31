import {
  announceOn,
  cornersOf,
  deskStore,
  liftShadows,
  pullSwing,
  raiseShadows,
  releaseSwing,
  startSwing,
  still,
  tipUp,
  turned,
  type LiftShadow,
  type Swing,
  type Vec,
} from "./deskUnits";
import { aimRayShadowsWithin } from "./rayShadow";

const NEAR = 70;

// Shared sheet measurement
/** The sheet's true centre and turn on screen. */
const measureSheet = (element: HTMLElement) => {
  const r = element.getBoundingClientRect();
  const [a, b] = cornersOf(element);

  return {
    x: r.x + r.width / 2,
    y: r.y + r.height / 2,
    turn: Math.atan2(b.y - a.y, b.x - a.x),
  };
};

/** A sheet in the hand: how it swings, and how far it is lifted (0 → 1). */
type Held = Swing & { lift: number; lifted: number; shadows: LiftShadow[] };

// Sheets kept in a home, taken out onto the desk
/** Sheets with a home in the folder (its right leaf, or the evidence
 * pocket): each can be pulled out and laid anywhere on the desk, and goes back
 * in, in front of the others, when put down near home. Taken out, a sheet
 * keeps its place and angle on screen and gets its own desk layer, so it can
 * be covered or cover things like any sheet put down. Where each sheet is (at
 * home, or on the desk) and the home's order are saved. Each gets a button of
 * its own for the keyboard, which takes it out beside the folder or puts it
 * back. */
const interactive = "[data-gem-clip], [data-desk-magnet], button";

/** A sheet's centre in canvas px, and its turn in radians. */
type Place = { x: number; y: number; turn: number };

type Saved = Record<string, Place & { z: number; width?: number }>;

type Home = {
  /** What its parts are saved under. */
  name: string;
  /** As announced: "put back in the …". */
  title: string;
  sheets: HTMLElement[];
  idOf: (sheet: HTMLElement) => string;
  nameOf: (sheet: HTMLElement) => string;
  /** Can sheets come out and go back in now? */
  ready: () => boolean;
  /** What a sheet is dropped near to go back. */
  spot: (sheet: HTMLElement) => Element;
  /** Where Enter lays a sheet: its centre on screen, and its turn. */
  beside: (sheet: HTMLElement) => Place;
  /** What is positioned on the desk for a sheet that is out: itself, or a
   * frame around it, and the sheet's centre in that. */
  carrier: (sheet: HTMLElement) => HTMLElement;
  centre: (sheet: HTMLElement) => { x: number; y: number };
  /** Moves a sheet onto the desk, `width` wide if it was saved so. */
  takeOut: (sheet: HTMLElement, width?: number) => void;
  /** Sizes a sheet that is out to the home as it is laid out now. */
  fit?: (sheet: HTMLElement) => void;
  /** Undoes `takeOut`, before the sheet is stacked again. */
  release: (sheet: HTMLElement) => void;
  /** The sheets at home, back to front. */
  stacked: () => HTMLElement[];
  /** Puts sheets in front of the others at home, in order. */
  stack: (sheets: HTMLElement[]) => void;
};

function initializeSheets(canvas: HTMLElement, home: Home) {
  const { sheets, idOf, nameOf, carrier } = home;
  const places = deskStore<Saved>(canvas, home.name);
  const order = deskStore<string[]>(canvas, `${home.name}-order`);
  let saved = places.load() ?? {};

  const announce = (text: string) => announceOn(canvas, text);
  /** Sheets still sliding after being let go, and how to stop each. */
  const glides = new Map<HTMLElement, () => void>();
  const isOut = (sheet: HTMLElement) => sheet.dataset.out !== undefined;

  const sheetAt = (target: EventTarget | null) =>
    sheets.find((sheet) => sheet.contains(target as Node | null));

  const canvasPoint = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect();
    return { x: x - box.left, y: y - box.top };
  };

  const moveTo = (sheet: HTMLElement, x: number, y: number) => {
    const c = home.centre(sheet);
    carrier(sheet).style.left = `${x - c.x}px`;
    carrier(sheet).style.top = `${y - c.y}px`;
  };

  /** On the desk: the sheet's centre at (x, y) in canvas px, turned `turn`. */
  const layOnDesk = (sheet: HTMLElement, at: Place, width?: number) => {
    if (!isOut(sheet)) {
      home.takeOut(sheet, width);
      sheet.dataset.out = "";
    }

    moveTo(sheet, at.x, at.y);
    carrier(sheet).style.rotate = `${at.turn}rad`;
    aimRayShadowsWithin(carrier(sheet));
  };

  /** Put down on the desk, it lies on top of what is there now. */
  const putDown = (sheet: HTMLElement) => {
    canvas.dispatchEvent(
      new CustomEvent("desk:lay", { detail: carrier(sheet) }),
    );
    announce(`${nameOf(sheet)} taken out and laid on the desk.`);
  };

  const putBack = (sheet: HTMLElement) => {
    if (!isOut(sheet)) return;
    glides.get(sheet)?.();
    delete carrier(sheet).dataset.deskLayer;
    carrier(sheet).style.removeProperty("z-index");
    home.release(sheet);
    delete sheet.dataset.out;
    home.stack([sheet]);
    aimRayShadowsWithin(sheet);
    canvas.dispatchEvent(new CustomEvent("desk:layout-changed"));
  };

  const returnHome = (sheet: HTMLElement) => {
    putBack(sheet);
    announce(`${nameOf(sheet)} put back in the ${home.title}.`);
  };

  /** Is a screen point over the sheet's home (or near it)? */
  const nearHome = (sheet: HTMLElement, x: number, y: number) => {
    if (!home.ready()) return false;
    const r = home.spot(sheet).getBoundingClientRect();

    return (
      x > r.left - NEAR &&
      x < r.right + NEAR &&
      y > r.top - NEAR &&
      y < r.bottom + NEAR
    );
  };

  const save = () => {
    const box = canvas.getBoundingClientRect();

    saved = Object.fromEntries(
      sheets.filter(isOut).map((sheet) => {
        const at = measureSheet(sheet);
        const width = parseFloat(sheet.style.width);

        return [
          idOf(sheet),
          {
            x: (at.x - box.left) / box.width,
            y: (at.y - box.top) / box.height,
            turn: at.turn,
            z: Number(carrier(sheet).style.zIndex) || 0,
            ...(width ? { width } : {}),
          },
        ];
      }),
    );

    places.save(saved);
    order.save(home.stacked().map(idOf));
  };

  // --- dragging ------------------------------------------------------------
  let drag: {
    sheet: HTMLElement;
    id: number;
    /** The sheet's middle, from the point it is held by. */
    centre: Vec;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    started: boolean;
    turn: number;
    held?: Held;
  } | null = null;

  /** Lifts the sheet off the desk, tipped up toward `hand` (from its middle),
   * or sets it down again at 0. */
  const liftTo = (
    sheet: HTMLElement,
    held: Held,
    lift: number,
    hand: Vec = { x: 0, y: 0 },
    turn = 0,
  ) => {
    const step = Math.round(lift * 4) / 4;
    if (step !== Math.round(held.lift * 4) / 4)
      raiseShadows(held.shadows, step);
    held.lift = lift;

    if (lift <= 0) carrier(sheet).style.removeProperty("transform");
    else {
      const tip = tipUp(hand, turn, lift);
      if (tip) carrier(sheet).style.transform = tip;
    }
  };

  /** Held (or sliding) with its grab point at `grab`, swung round it. */
  const swingTo = (
    sheet: HTMLElement,
    held: Held,
    grab: Vec,
    centre: Vec,
    turn: number,
    lift: number,
  ) => {
    const c = turned(centre, held.turn);
    moveTo(sheet, grab.x + c.x, grab.y + c.y);
    carrier(sheet).style.rotate = `${turn + held.turn}rad`;
    liftTo(sheet, held, lift, { x: -c.x, y: -c.y }, turn + held.turn);
    aimRayShadowsWithin(carrier(sheet), true);
  };

  /** Let go on the desk: a short slide, still turning, as other sheets do. */
  const glide = (sheet: HTMLElement, held: Held, centre: Vec, turn: number) => {
    let { velocity, spin } = releaseSwing(held, 700);
    let grab = held.pointer,
      time = performance.now(),
      frame = 0;

    const stop = () => {
      cancelAnimationFrame(frame);
      glides.delete(sheet);
      liftTo(sheet, held, 0);
      aimRayShadowsWithin(carrier(sheet));
      canvas.dispatchEvent(new CustomEvent("desk:layout-changed"));
      save();
    };

    const step = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, now - time) / 1000),
        friction = Math.exp(-dt * 13);

      time = now;
      spin *= friction;
      held.turn += spin * dt;
      grab = { x: grab.x + velocity.x * dt, y: grab.y + velocity.y * dt };
      velocity = { x: velocity.x * friction, y: velocity.y * friction };
      swingTo(
        sheet,
        held,
        grab,
        centre,
        turn,
        Math.max(0, held.lift - dt / 0.12),
      );

      if (
        Math.hypot(velocity.x, velocity.y) > 6 ||
        Math.abs(spin) > 0.02 ||
        held.lift > 0
      )
        frame = requestAnimationFrame(step);
      else stop();
    };

    glides.set(sheet, stop);
    frame = requestAnimationFrame(step);
  };

  let swallowClick = 0;

  canvas.addEventListener(
    "pointerdown",
    (event) => {
      if (event.button !== 0 || !event.isPrimary || drag) return;
      const sheet = sheetAt(event.target);
      if (!sheet || (event.target as Element).closest(interactive)) return;
      if (!isOut(sheet) && !home.ready()) return;

      // The folder (or desk) must not pick itself up instead.
      event.stopPropagation();
      glides.get(sheet)?.();

      const at = measureSheet(sheet);

      drag = {
        sheet,
        id: event.pointerId,
        centre: { x: at.x - event.clientX, y: at.y - event.clientY },
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        started: false,
        turn: at.turn,
      };
    },
    true,
  );

  window.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    const { sheet } = drag;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    const grab = canvasPoint(event.clientX, event.clientY);

    if (!drag.started) {
      if (
        Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 5
      )
        return;

      // Lifted onto the desk, above everything.
      drag.started = true;

      // One that grows on the way out stays held by the same spot.
      const grow = isOut(sheet) ? 1 : Number(sheet.dataset.outScale ?? 1);
      drag.centre = { x: drag.centre.x * grow, y: drag.centre.y * grow };

      layOnDesk(sheet, {
        x: grab.x + drag.centre.x,
        y: grab.y + drag.centre.y,
        turn: drag.turn,
      });
      drag.held = {
        ...startSwing(grab, Math.sqrt(sheet.offsetWidth * sheet.offsetHeight)),
        lift: 0,
        lifted: performance.now(),
        // Its own shadow: its backing's, or the sheet's where it has none.
        shadows: liftShadows(canvas, [
          ...(sheet.matches("[data-ray-caster]") ? [sheet] : []),
          ...sheet.querySelectorAll<HTMLElement>(
            "[data-paper-backing][data-ray-caster]",
          ),
        ]),
      };
      carrier(sheet).style.zIndex = "1000003";
      sheet.dataset.dragging = "true";
      document.documentElement.style.cursor = "grabbing";
    }

    event.preventDefault();
    const held = drag.held!;
    const t = Math.min(1, (performance.now() - held.lifted) / 140);
    pullSwing(held, grab, drag.centre);

    swingTo(
      sheet,
      held,
      grab,
      drag.centre,
      drag.turn,
      still() ? 0 : 1 - (1 - t) * (1 - t),
    );

    sheet.toggleAttribute(
      "data-near-home",
      nearHome(sheet, event.clientX, event.clientY),
    );
  });

  const drop = () => {
    if (!drag) return;
    const { sheet, started, held, centre, turn, lastX, lastY } = drag;
    drag = null;
    if (!started) return;

    swallowClick = performance.now() + 300;
    document.documentElement.style.removeProperty("cursor");
    delete sheet.dataset.dragging;
    sheet.removeAttribute("data-near-home");

    if (nearHome(sheet, lastX, lastY)) {
      if (held) liftTo(sheet, held, 0);
      returnHome(sheet);
    } else {
      carrier(sheet).style.removeProperty("z-index");
      putDown(sheet);
      if (held && !still()) glide(sheet, held, centre, turn);
      else aimRayShadowsWithin(carrier(sheet));
    }

    save();
  };

  for (const name of ["pointerup", "pointercancel"] as const)
    window.addEventListener(name, (event) => {
      if (event.pointerId === drag?.id) drop();
    });

  // Switching windows mid-drag puts it down where it is.
  window.addEventListener("blur", drop);

  // Holding a sheet by one of its links doesn't open the link's menu.
  canvas.addEventListener("contextmenu", (event) => {
    if (drag && (event as PointerEvent).pointerType !== "mouse")
      event.preventDefault();
  });

  // A drag never follows a link or toggles the folder.
  canvas.addEventListener(
    "click",
    (event) => {
      if (performance.now() < swallowClick && sheetAt(event.target)) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    },
    true,
  );

  canvas.addEventListener("dragstart", (event) => {
    if (sheetAt(event.target)) event.preventDefault();
  });

  // Keyboard: a sheet's button, as big as the sheet but clear of the pointer,
  // takes it out (beside the folder) or puts it back.
  for (const sheet of sheets) {
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.dataset.sheetToggle = "";
    toggle.className = "pointer-events-none absolute inset-0";
    toggle.setAttribute(
      "aria-label",
      `${sheet.getAttribute("aria-label")}. Drag it out of the ${home.title} to read; Enter to take it out or put it back; Space to read it up close once it is out.`,
    );

    toggle.addEventListener("click", () => {
      if (!home.ready()) return;

      if (isOut(sheet)) returnHome(sheet);
      else {
        const at = home.beside(sheet);
        layOnDesk(sheet, { ...canvasPoint(at.x, at.y), turn: at.turn });
        putDown(sheet);
      }

      toggle.focus({ preventScroll: true });
      save();
    });

    sheet.prepend(toggle);
  }

  /** Lays a sheet where it was saved, on the desk as big as it is now. */
  const layAsSaved = (sheet: HTMLElement) => {
    const at = saved[idOf(sheet)];
    if (!at || ![at.x, at.y, at.turn].every(Number.isFinite)) return false;
    const box = canvas.getBoundingClientRect();

    layOnDesk(
      sheet,
      { x: at.x * box.width, y: at.y * box.height, turn: at.turn },
      at.width,
    );

    return true;
  };

  // Saved: sheets left out on the desk go back where they were.
  for (const sheet of sheets)
    if (layAsSaved(sheet)) {
      carrier(sheet).style.zIndex = String(saved[idOf(sheet)]!.z);
      carrier(sheet).dataset.deskLayer = "";
    }

  // They keep their place on the desk as it is laid out for a new size.
  let resizeFrame = 0;

  window.addEventListener("resize", () => {
    cancelAnimationFrame(resizeFrame);

    resizeFrame = requestAnimationFrame(() => {
      // Hidden below 1024px, the desk measures zero.
      if (drag?.started || !canvas.clientWidth) return;
      for (const stop of [...glides.values()]) stop();

      for (const sheet of sheets.filter(isOut)) {
        home.fit?.(sheet);
        layAsSaved(sheet);
      }

      canvas.dispatchEvent(new CustomEvent("desk:layout-changed"));
    });
  });

  // Those at home, in the order they were left.
  home.stack(
    (order.load() ?? []).flatMap(
      (id) => sheets.find((sheet) => idOf(sheet) === id && !isOut(sheet)) ?? [],
    ),
  );

  // The canvas reset puts every sheet back home, in its first order.
  canvas.addEventListener("desk:reset", () => {
    sheets.forEach(putBack);
    home.stack(sheets);
    saved = {};
    places.clear();
    order.clear();
  });
}

// Sheets in the folder leaf
/** Papers lying in the folder's right leaf (`data-folder-sheet`), out only
 * while the folder is open and still. A sheet is carried in a transparent
 * frame the size of the leaf (so its type, sized to the leaf, stays as it
 * was), turned about the sheet's own centre. `data-out-scale` makes a sheet
 * larger on the desk than the leaf has room for. A hidden twin keeps the
 * sheet's place in the leaf. */
export function initializeFolderSheets(canvas: HTMLElement) {
  const sheets = [
    ...canvas.querySelectorAll<HTMLElement>("[data-folder-sheet]"),
  ];

  if (!sheets.length) return;

  // All the sheets lie in the same leaf, stacked in document order.
  const papers = sheets[0]!.parentElement!;
  const folder = papers.closest<HTMLElement>("[data-work-folder]")!;

  const homes = new Map<
    HTMLElement,
    { place: HTMLElement; frame: HTMLElement }
  >();

  /** The frame for a sheet: the leaf's size, turning about the sheet's centre. */
  const frameFor = (sheet: HTMLElement) => {
    const known = homes.get(sheet);
    if (known) return known;

    const frame = document.createElement("div");
    frame.dataset.sheetFrame = "";

    Object.assign(frame.style, {
      position: "absolute",
      pointerEvents: "none",
      containerType: "inline-size",
      // Ink colour is inherited from the folder; carry it out with the sheet.
      color: getComputedStyle(sheet).color,
    });

    // Its place in the leaf, empty, so the sheet knows where home is.
    const place = sheet.cloneNode(false) as HTMLElement;

    for (const name of [...place.getAttributeNames()])
      if (name !== "class") place.removeAttribute(name);

    place.setAttribute("aria-hidden", "true");
    place.style.visibility = "hidden";
    place.style.pointerEvents = "none";

    const entry = { place, frame };
    homes.set(sheet, entry);
    return entry;
  };

  const centre = (sheet: HTMLElement) => ({
    x: sheet.offsetLeft + sheet.offsetWidth / 2,
    y: sheet.offsetTop + sheet.offsetHeight / 2,
  });

  const leaf = papers.closest<HTMLElement>("[data-folder-inside]")!;

  const fit = (sheet: HTMLElement) => {
    const { frame } = frameFor(sheet);
    const scale = Number(sheet.dataset.outScale ?? 1);
    frame.style.width = `${leaf.offsetWidth * scale}px`;
    frame.style.height = `${leaf.offsetHeight * scale}px`;
    const c = centre(sheet);
    frame.style.transformOrigin = `${c.x}px ${c.y}px`;
  };

  initializeSheets(canvas, {
    name: "folder-sheets",
    title: "folder",
    sheets,
    idOf: (sheet) => sheet.dataset.folderSheet!,
    nameOf: (sheet) => sheet.getAttribute("aria-label") ?? "Folder sheet",
    ready: () =>
      folder.dataset.open === "true" && folder.dataset.animating !== "true",
    spot: (sheet) => frameFor(sheet).place,
    beside: (sheet) => {
      const stage = folder
        .querySelector("[data-folder-stage]")!
        .getBoundingClientRect();

      const at = measureSheet(sheet);
      const scale = Number(sheet.dataset.outScale ?? 1);

      return {
        ...at,
        x: Math.min(innerWidth - 40, stage.right + sheet.offsetWidth * 0.55),
        // No higher than the folder, even if it stands out of the top.
        y: Math.max(at.y, stage.top + (sheet.offsetHeight * scale) / 2),
      };
    },
    carrier: (sheet) => frameFor(sheet).frame,
    centre,
    takeOut: (sheet) => {
      const { place, frame } = frameFor(sheet);
      sheet.before(place);
      sheet.style.rotate = "none";
      frame.append(sheet);
      canvas.append(frame);
      fit(sheet);
    },
    fit,
    release: (sheet) => {
      const { place, frame } = frameFor(sheet);
      place.remove();
      frame.remove();
      sheet.style.removeProperty("rotate");
    },
    stacked: () => [
      ...papers.querySelectorAll<HTMLElement>(":scope > [data-folder-sheet]"),
    ],
    stack: (sheets) => papers.append(...sheets),
  });
}

// Journal pocket sheets
/** Journal log sheets in the folder's evidence pocket
 * (JournalPocket.astro). In the pocket a sheet folds and moves with the
 * folder; taken out, it moves to the desk itself. The sheets in the pocket
 * fan out again in their new order whenever one leaves or comes back. */
export function initializeJournalPocket(canvas: HTMLElement) {
  const pocket = canvas.querySelector<HTMLElement>("[data-journal-pocket]");
  if (!pocket) return;

  const sheets = [
    ...pocket.querySelectorAll<HTMLElement>("[data-pocket-sheet]"),
  ];

  // The sleeve in front; sheets in the pocket sit before it, back to front.
  const sleeve = pocket.querySelector(":scope > :not([data-pocket-sheet])");

  const stacked = () => [
    ...pocket.querySelectorAll<HTMLElement>(":scope > [data-pocket-sheet]"),
  ];

  /** Stacks the sheets in the pocket in their order (as JournalPocket.astro
   * first lays them), each one a step lower and in front of the last. Each
   * keeps its own lean. */
  const arrange = () =>
    stacked().forEach((sheet, i) => {
      sheet.style.setProperty("--slot-y", `${i * 5.2}cqw`);
      sheet.style.zIndex = String(i + 1);
    });

  initializeSheets(canvas, {
    name: "journal",
    title: "evidence pocket",
    sheets,
    idOf: (sheet) => sheet.dataset.entry!,
    nameOf: (sheet) =>
      sheet.querySelector("h3")?.textContent?.trim() ?? "Journal entry",
    ready: () => true,
    spot: () => pocket,
    beside: (sheet) => {
      const r = pocket.getBoundingClientRect();

      return {
        x: r.left - sheet.offsetWidth * 0.75,
        y: r.top + r.height / 2 + Number(sheet.dataset.slot) * 24,
        turn: -0.05,
      };
    },
    carrier: (sheet) => sheet,
    // Laid by its middle (see `translate`).
    centre: () => ({ x: 0, y: 0 }),
    // It keeps the width it has in the pocket.
    takeOut: (sheet, width = sheet.offsetWidth) => {
      canvas.append(sheet);
      Object.assign(sheet.style, {
        position: "absolute",
        width: `${width}px`,
        translate: "-50% -50%",
      });
      arrange();
    },
    release: (sheet) => {
      for (const name of ["position", "left", "top", "width"])
        sheet.style.removeProperty(name);
      sheet.style.translate = "var(--slot-x) var(--slot-y)";
      sheet.style.rotate = "var(--slot-turn)";
    },
    stacked,
    stack: (sheets) => {
      for (const sheet of sheets) pocket.insertBefore(sheet, sleeve);
      arrange();
    },
  });
}

// Closing the folder over desk items
/** Closing the kraft folder with something lying on it (a sheet, a pen, a
 * loose clip or magnet): nothing is shut inside. The folder is brought up
 * over whatever lies on it first, then closes; everything else stays where
 * it is. Hardware attached to the folder itself (clips on its edges, magnets
 * on its faces) folds with it as before. */
export function initializeFolderClose(canvas: HTMLElement) {
  const zOf = (element: Element) =>
    Number(getComputedStyle(element).zIndex) || 0;

  /** Does `element` lie over the folder's spread anywhere? */
  const over = (element: Element, stage: HTMLElement) => {
    const a = element.getBoundingClientRect(),
      b = stage.getBoundingClientRect();

    return (
      a.left < b.right &&
      a.right > b.left &&
      a.top < b.bottom &&
      a.bottom > b.top
    );
  };

  canvas.addEventListener("desk:folder-fold", (event) => {
    const folder = event.target instanceof HTMLElement ? event.target : null;
    const folderItem = folder?.closest<HTMLElement>("[data-movable-item]");
    const { opening } = (event as CustomEvent<{ opening: boolean }>).detail;
    const stage = folder?.querySelector<HTMLElement>("[data-folder-stage]");
    if (!folder || !folderItem || !stage || opening) return;
    const folderZ = zOf(folderItem);

    const onTop = [
      ...canvas.querySelectorAll<HTMLElement>("[data-movable-item]"),
      ...canvas.querySelectorAll<HTMLElement | SVGElement>(
        "[data-gem-clip], [data-desk-magnet]",
      ),
    ].some(
      (element) =>
        element !== folderItem &&
        element.closest("[data-desk-canvas]") === canvas &&
        !element.closest("[data-clip-surface]") &&
        zOf(element) > folderZ &&
        over(element, stage),
    );

    if (onTop)
      canvas.dispatchEvent(
        new CustomEvent("desk:raise", { detail: folderItem }),
      );
  });
}
