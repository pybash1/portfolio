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
