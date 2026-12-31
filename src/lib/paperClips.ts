import {
  hardwareKeys,
  initializeHardware,
  pointOn,
  sheetsAt,
  type Piece,
  type Placement,
} from "./deskHardware";
import { clippedUnit, cornerProbes, cornersOf, frameOf } from "./deskUnits";
import { setRayShadowHeight, updateRayShadow } from "./rayShadow";

/** Paper clips: how one grips the edge of a sheet, folds with the folder and
 * turns over with a stack. Picking up, putting down and saving are in
 * deskHardware.ts. x/y are for the bend of its jaw. */
type Edge = "top" | "right" | "bottom" | "left";

type ClipPlacement = Placement & { edge: Edge };

const width = 48;
const jaw = (width * 30) / 76;
const angles = { top: 0, right: 90, bottom: 180, left: -90 };

// Height (CSS px) of a whole clip above what it lies on: loose (its loops bow
// off the surface), or carried.
const resting = 6,
  carried = 16;

// Re-aim every shadow of a clip at the desk light after it turns or lifts.
const aim = (element: SVGSVGElement, height?: number) => {
  const desk = element.querySelector<SVGFilterElement>(
    `filter[id="${element.dataset.gemDeskShadow}"]`,
  );

  if (height !== undefined) setRayShadowHeight(desk, height, element);

  element
    .querySelectorAll<SVGFilterElement>("filter[data-ray-shadow]")
    .forEach((filter) => {
      if (filter !== desk) updateRayShadow(filter);
    });

  if (desk && height === undefined) updateRayShadow(desk, element);
};

export function initializePaperClips(canvas: HTMLElement) {
  const key = hardwareKeys();

  const surfaces = new Map(
    [...canvas.querySelectorAll<HTMLElement>("[data-clip-surface]")].map(
      (surface) => {
        const generated = key(surface, "paper");

        // Preserve folder attachment identities when the two faces change DOM order.
        const stable =
          surface.closest("[data-movable-id]") &&
          surface.dataset.clipSurfaceKey;

        return [
          surface,
          stable ? generated.replace(/\d+$/, stable) : generated,
        ];
      },
    ),
  );

  /** Re-seated on top of its stack: which of its sides shows (see reseat). */
  const showSide = (element: SVGSVGElement, view: string | undefined) => {
    if (view) element.dataset.stackView = view;
    else delete element.dataset.stackView;
  };

  const mounted = (element: SVGSVGElement, value: boolean) => {
    element.dataset.mounted = String(value);
    const rear = element.querySelector("[data-gem-rear]");

    if (value)
      rear?.setAttribute("clip-path", `url(#${element.dataset.gemMask})`);
    else rear?.removeAttribute("clip-path");

    const front = element.querySelector<SVGGElement>("[data-gem-front]");
    if (front) front.style.display = value ? "" : "none";
  };

  // Real paper outlines (in a 1000-unit box), where a sheet's edges are not
  // its box: a folder's die-cut leaves (drawn mirrored) and torn cuttings.
  const outlines = new Map<
    HTMLElement,
    { shape: SVGGeometryElement; mirrored: boolean }
  >();

  for (const surface of surfaces.keys()) {
    const shape = surface.querySelector<SVGGeometryElement>(
      "[data-clip-outline]",
    );

    if (shape?.closest("[data-clip-surface]") === surface)
      outlines.set(surface, { shape, mirrored: false });
  }

  const folderClipLayers = new Map<
    HTMLElement,
    { open: HTMLElement; closed: HTMLElement }
  >();

  for (const surface of surfaces.keys()) {
    if (!surface.matches("[data-folder-leaf]")) continue;

    const outline = surface.querySelector<SVGPathElement>(
      "[data-folder-exterior] [data-folder-stock] g > path",
    );

    if (outline) outlines.set(surface, { shape: outline, mirrored: true });

    const layer = (inside: boolean) => {
      const plane = document.createElement("div");
      plane.dataset.folderClipLayer = inside ? "inside" : "outside";

      // Keep the leaf's attachment coordinates on both faces. The inside face
      // is reversed, so mirror its clip layer back into physical leaf space.
      plane.className = inside
        ? "pointer-events-none absolute inset-0 z-[1000002] -scale-x-100"
        : "pointer-events-none absolute inset-0 z-[1000002]";

      surface
        .querySelector(
          inside ? "[data-folder-inside]" : "[data-folder-exterior]",
        )!
        .append(plane);

      return plane;
    };

    folderClipLayers.set(surface, { open: layer(true), closed: layer(false) });
  }

  const mountOnFolderFace = (element: SVGSVGElement, surface: HTMLElement) => {
    const layers = folderClipLayers.get(surface);
    if (!layers) return;

    const plane =
      surface.dataset.leafFacing === "open" ? layers.open : layers.closed;

    if (element.parentElement !== plane) {
      plane.append(element);
      aim(element);
    }
  };

  /** Where an edge really is, at a point along it: the box edge, or the
   * sheet's own outline (a folder's inset front and projecting rear tab, a
   * cutting's torn rim) where it has one. */
  const edgeAt = (surface: HTMLElement, edge: Edge, along: number) => {
    const outline = outlines.get(surface);
    const near = edge === "left" || edge === "top";
    if (!outline) return near ? 0 : 1;

    const across = edge === "top" || edge === "bottom";
    let inside = 0.5,
      outside = near ? -0.1 : 1.1;

    for (let i = 0; i < 18; i++) {
      const t = (inside + outside) / 2;
      const x = across ? along : t,
        y = across ? t : along;

      const point = new DOMPoint(
        (outline.mirrored ? 1 - x : x) * 1000,
        y * 1000,
      );

      if (outline.shape.isPointInFill(point)) inside = t;
      else outside = t;
    }

    return (inside + outside) / 2;
  };

  // A leaf's spine side is a fold in continuous stock, not a free paper edge:
  // a clip there would be buried in the hinge once the folder closes.
  const hinged = (surface: HTMLElement, edge: Edge) =>
    surface.dataset.folderLeaf === edge;

  const targetAt = (x: number, y: number): ClipPlacement | null => {
    const hit = document
      .elementsFromPoint(x, y)
      .find((el) => el.closest("[data-movable-item]"))
      ?.closest("[data-movable-item]");

    const targets: {
      surface: HTMLElement;
      placement: ClipPlacement;
      distance: number;
    }[] = [];

    for (const surface of surfaces.keys()) {
      if (
        !surface.getClientRects().length ||
        surface.closest("[hidden],[inert]")
      )
        continue;

      // The hinge backing is not a sheet. Overlapping closed leaves also have
      // nearly identical edges, so distance alone can attach behind the cover.
      if (surface.hasAttribute("data-folder-board")) continue;
      const folder = surface.closest<HTMLElement>("[data-work-folder]");

      if (folder) {
        if (folder.dataset.animating === "true") continue;
        const leaf = surface.closest<HTMLElement>("[data-folder-leaf]");

        if (
          folder.dataset.folderFacing === "closed" &&
          leaf?.dataset.folderLeaf !== folder.dataset.foldSide
        )
          continue;
      }

      if (getComputedStyle(surface).visibility !== "visible") continue;

      const local = pointOn(surface, x, y);
      if (!local) continue;
      const { x: u, y: v, w, h } = local;

      if (u < -42 / w || u > 1 + 42 / w || v < -42 / h || v > 1 + 42 / h)
        continue;

      const insetX = Math.min(0.25, width / 2 / w),
        insetY = Math.min(0.25, width / 2 / h);

      const alongX = Math.max(insetX, Math.min(1 - insetX, u)),
        alongY = Math.max(insetY, Math.min(1 - insetY, v));

      const edgeY = Math.max(0.001, Math.min(0.999, v));

      const left = edgeAt(surface, "left", edgeY),
        right = edgeAt(surface, "right", edgeY),
        top = edgeAt(surface, "top", alongX),
        bottom = edgeAt(surface, "bottom", alongX);

      const edges: [Edge, number][] = [
        ["top", Math.abs(v - top) * h],
        ["right", Math.abs(right - u) * w],
        ["bottom", Math.abs(bottom - v) * h],
        ["left", Math.abs(u - left) * w],
      ];

      const [edge, distance] = edges
        .filter(([edge]) => !hinged(surface, edge))
        .sort((a, b) => a[1] - b[1])[0]!;

      if (distance > 42) continue;

      targets.push({
        surface,
        distance,
        placement: {
          surface: surfaces.get(surface)!,
          edge,
          x: edge === "left" ? left : edge === "right" ? right : alongX,
          y: edge === "top" ? top : edge === "bottom" ? bottom : alongY,
        },
      });
    }

    targets.sort(
      (a, b) =>
        Number(b.surface.closest("[data-movable-item]") === hit) -
          Number(a.surface.closest("[data-movable-item]") === hit) ||
        a.distance - b.distance,
    );

    return targets[0]?.placement ?? null;
  };

  /** Every other sheet the clip actually holds. Like a real clip, a sheet is
   * held only if its edge lies inside the clip's mouth: it is under the arms
   * (from just inside the clipped edge to 24px in, across the clip's width)
   * and it does not carry on past that edge, where the bend wraps. A sheet
   * that runs on beyond the bend is not held: the back arm merely slides
   * between the sheets, and the clip is covered or not by ordinary stacking.
   * The folder folds in 3D and is never held; a sheet clipped to it is not
   * carried with it. */
  const gripped = (surface: HTMLElement, placement: ClipPlacement) => {
    const owner = surface.closest<HTMLElement>("[data-movable-item]");

    if (
      !owner ||
      surface.closest("[data-work-folder]") ||
      !surfaces.has(surface)
    )
      return [];

    const [o, a, b] = cornersOf(surface);

    const w = Math.hypot(a.x - o.x, a.y - o.y),
      h = Math.hypot(b.x - o.x, b.y - o.y);

    if (w < 1 || h < 1) return [];

    // Local unit steps: inward from the edge, and along it.
    const vertical = placement.edge === "left" || placement.edge === "right";

    const inward =
      placement.edge === "left"
        ? [1 / w, 0]
        : placement.edge === "right"
          ? [-1 / w, 0]
          : placement.edge === "top"
            ? [0, 1 / h]
            : [0, -1 / h];

    const along = vertical ? [0, 1 / h] : [1 / w, 0];

    const idsAt = (depth: number, side: number) => {
      const u = placement.x + inward[0]! * depth + along[0]! * side,
        v = placement.y + inward[1]! * depth + along[1]! * side;

      return sheetsAt(
        canvas,
        owner,
        o.x + u * (a.x - o.x) + v * (b.x - o.x),
        o.y + u * (a.y - o.y) + v * (b.y - o.y),
      ).map((item) => item.dataset.movableId!);
    };

    const under = new Set<string>(),
      beyond = new Set<string>();

    for (const side of [-6, 0, 6]) {
      for (const depth of [6, 14, 24])
        idsAt(depth, side).forEach((id) => under.add(id));

      // Past the clipped edge, under the bend (a few px of misalignment is fine).
      for (const depth of [-5, -10])
        idsAt(depth, side).forEach((id) => beyond.add(id));
    }

    return [...under].filter((id) => !beyond.has(id));
  };

  const { pieces, saved, place, restore, surfaceOf, carrying } =
    initializeHardware<SVGSVGElement, ClipPlacement>(canvas, {
      store: "clips",
      selector: "[data-gem-clip]",
      key: (element) => key(element, "gem"),
      name: "Paper clip",
      put: "attached",
      on: "to",
      holding: "clipping",
      surfaces,
      loose: { edge: "top" },
      valid: ({ edge }) => Object.hasOwn(angles, edge),
      targetAt,
      grip: jaw,
      prepare: (element) => {
        element.setAttribute(
          "class",
          "pointer-events-auto absolute block overflow-visible touch-none cursor-grab select-none",
        );

        element.removeAttribute("style");
        element.style.width = `${width}px`;
        element.style.height = `${(width * 140) / 76}px`;
        element.style.zIndex = "1000001";
      },
      fits: (surface, placement) => {
        const { edge } = placement;
        if (hinged(surface, edge)) return false;

        if (outlines.has(surface)) {
          if (edge === "left" || edge === "right")
            placement.x = edgeAt(surface, edge, placement.y);
          else placement.y = edgeAt(surface, edge, placement.x);
        }

        return true;
      },
      // Attachments stay on their physical paper/leaf. Closing the opposite leaf
      // must not transplant an interior clip onto the outside of the back cover.
      dress: (element, at) => {
        const inHand = at === "carried";
        const surface = inHand ? undefined : at.surface;
        const angle = inHand || !surface ? -12 : angles[at.placement.edge];

        Object.assign(element.style, {
          transformOrigin: inHand ? "" : `50% ${jaw}px`,
          transform: `translate(-50%, -${jaw}px) rotate(${angle}deg)`,
          // Off the paper it casts its own shadow.
          filter: surface ? "" : `url(#${element.dataset.gemDeskShadow})`,
        });

        mounted(element, !!surface);
        showSide(element, undefined);
        if (surface) mountOnFolderFace(element, surface);
      },
      restored: (element) =>
        mounted(element, element.dataset.mounted === "true"),
      aim: (element, inHand) => aim(element, inHand ? carried : resting),
      held: (_, surface, placement) => gripped(surface, placement),
      dropped: () => reseat(),
      reset: () => folders.forEach(syncFolderClips),
    });

  // A clip is part of its paper face, not an independently depth-sorted SVG
  // floating above both covers. Switch faces only at the edge-on midpoint;
  // the same clip and physical leaf remain attached throughout the fold.
  const clipFaces = new MutationObserver((records) => {
    for (const { target } of records) {
      const leaf = target as HTMLElement;

      for (const { element } of pieces) {
        if (
          element.parentElement?.matches("[data-folder-clip-layer]") &&
          element.closest("[data-folder-leaf]") === leaf
        )
          mountOnFolderFace(element, leaf);
      }
    }
  });

  for (const leaf of folderClipLayers.keys())
    clipFaces.observe(leaf, {
      attributes: true,
      attributeFilter: ["data-leaf-facing"],
    });

  function syncFolderClips(folder: HTMLElement) {
    for (const clip of pieces) {
      if (carrying(clip)) continue;
      const placement = saved[clip.key];

      const surface = placement
        ? surfaceOf(placement)
        : clip.initial.parent instanceof Element
          ? clip.initial.parent.closest<HTMLElement>("[data-clip-surface]")
          : null;

      if (surface?.closest("[data-work-folder]") !== folder) continue;

      if (placement) place(clip, placement);
      else {
        restore(clip, clip.initial);
        surface.append(clip.element);
        mountOnFolderFace(clip.element, surface);
      }
    }
  }

  const folders = [
    ...canvas.querySelectorAll<HTMLElement>("[data-work-folder]"),
  ];

  folders.forEach(syncFolderClips);

  canvas.addEventListener("desk:folder-toggle", (event) => {
    if (event.target instanceof HTMLElement && folders.includes(event.target))
      syncFolderClips(event.target);
  });

  [...surfaces.keys()].forEach(cornerProbes);

  /** A clip wraps the edge of the whole stack it binds, so it always shows
   * above the stack's top sheet. When its home sheet is not on top (it was
   * clipped from underneath, or the stack was turned over), seat it on the top
   * sheet at exactly the same place on screen, showing the side that faces
   * up: its front arm, or its back arm when its home sheet lies face-down. */
  const homeOf = (clip: Piece<SVGSVGElement>) => {
    const p = saved[clip.key];
    if (carrying(clip) || !p?.surface || !p.binds?.length) return null;

    const home = surfaceOf(p);

    const item = home?.closest<HTMLElement>("[data-movable-item]");
    return home && item ? { p, home, item } : null;
  };

  const stacked = (item: HTMLElement) =>
    clippedUnit(canvas, item).sort(
      (a, b) =>
        Number(getComputedStyle(a).zIndex) - Number(getComputedStyle(b).zIndex),
    );

  const faceDown = (home: HTMLElement, item: HTMLElement) =>
    item.dataset.turnedOver === "true" ||
    !!home.closest('[data-map-sheet][data-facing="back"]');

  /** Where a clip, as now drawn, sits in `top`'s own coordinates (all at rest). */
  const seatOn = (element: SVGSVGElement, top: HTMLElement) => {
    const surface = top.querySelector<HTMLElement>("[data-clip-surface]");
    const screen = element.getScreenCTM();
    if (!surface || !screen || !surfaces.has(surface)) return null;

    // Clip user units → the top sheet's local px, reproducing its place on screen.
    return {
      surface,
      transform: frameOf(surface)
        .inverse()
        .multiply(screen)
        .scale(76 / width)
        .toString(),
    };
  };

  const sit = (
    element: SVGSVGElement,
    seat: { surface: HTMLElement; transform: string },
    view: string,
  ) => {
    seat.surface.append(element);

    Object.assign(element.style, {
      left: "0",
      top: "0",
      transformOrigin: "0 0",
      transform: seat.transform,
    });

    showSide(element, view);
    aim(element);
  };

  function reseat() {
    for (const clip of pieces) {
      const found = homeOf(clip);
      if (!found) continue;
      const { p, home, item } = found;
      const top = stacked(item).at(-1)!;
      const element = clip.element;
      const view = faceDown(home, item) ? "reverse" : "obverse";

      if (top === item) {
        if (
          element.closest("[data-movable-item]") !== item ||
          element.dataset.stackView
        )
          place(clip, p);

        continue;
      }

      if (
        element.closest("[data-movable-item]") === top &&
        element.dataset.stackView === view
      )
        continue;

      if (
        element.closest("[data-movable-item]") !== item ||
        element.dataset.stackView
      )
        place(clip, p);

      const seat = seatOn(element, top);
      if (seat) sit(element, seat, view);
    }
  }

  // Turning a stack over: plan each binding clip's seat while all is at rest,
  // and hand it over at the half-turn, when the stack's order reverses, so it
  // rides the turn on whichever sheet is on top and never pops in afterwards.
  let handover: (() => void)[] = [];

  canvas.addEventListener("desk:turn-start", (event) => {
    const stack = (event as CustomEvent<{ stack: HTMLElement[] }>).detail.stack;
    handover = [];

    for (const clip of pieces) {
      const found = homeOf(clip);
      if (!found || !stack.includes(found.item)) continue;
      const { p, home, item } = found;
      const order = stacked(item);
      const next = order[0]!;
      const view = faceDown(home, item) ? "obverse" : "reverse";

      // Everything is at rest: take its seat on the next top sheet from its
      // home place, then put it back where it is now.
      const element = clip.element;

      const current =
        element.closest("[data-movable-item]") === item &&
        !element.dataset.stackView
          ? null
          : {
              at: element.closest<HTMLElement>("[data-movable-item]")!,
              view: element.dataset.stackView,
            };

      if (current) place(clip, p);
      const seat = next === item ? null : seatOn(element, next);

      if (current) {
        const back = seatOn(element, current.at);
        if (back) sit(element, back, current.view ?? "obverse");
      }

      // Going home mid-turn: aim it as it will rest when the turn settles, not
      // from the edge-on frame of the half-turn.
      if (next === item)
        handover.push(() => {
          place(clip, p);

          element
            .querySelectorAll<SVGFilterElement>("filter[data-ray-shadow]")
            .forEach((filter) => updateRayShadow(filter, null, false, true));
        });
      else if (seat) handover.push(() => sit(element, seat, view));
    }
  });

  canvas.addEventListener("desk:restack", () => {
    handover.forEach((run) => run());
    handover = [];
  });

  // Stacks settle after turning over, flipping, folding or loading.
  canvas.addEventListener("desk:settled", reseat);

  let reseatFrame = 0;

  window.addEventListener("resize", () => {
    cancelAnimationFrame(reseatFrame);
    reseatFrame = requestAnimationFrame(reseat);
  });
}
