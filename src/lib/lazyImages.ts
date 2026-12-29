import { aimPen } from "./rayShadow";

/** Images held back until needed. SVG images have no loading="lazy", so theirs
 * wait in data-href (an <img>'s in data-src). */

/** Load every image held back within an element, each shown once it can be
 * painted at once. Resolves when all are. */
export function loadImages(root: Element) {
  const images = root.querySelectorAll<HTMLImageElement | SVGImageElement>(
    "img[data-src], image[data-href]",
  );

  return Promise.all(
    [...images].map(async (image) => {
      const name = image instanceof SVGImageElement ? "href" : "src";
      const source = image.dataset[name]!;
      delete image.dataset[name];

      const picture = new Image();
      picture.src = source;
      await picture.decode().catch(() => undefined);
      image.setAttribute(name, source);
    }),
  );
}

/** Load each [data-lazy-images] element's images as it nears the screen, or all
 * of them now (`atOnce`; resolves when they are ready). Each is hidden, shadow
 * and all, until then, and fades in if the desk is already showing. */
export async function initializeLazyImages(
  canvas: HTMLElement,
  atOnce: boolean,
) {
  const elements = [...canvas.querySelectorAll("[data-lazy-images]")];

  // Pens and boards left turned load only the renders for how they lie.
  canvas
    .querySelectorAll<SVGSVGElement>("svg[data-pen], svg[data-breadboard]")
    .forEach(aimPen);

  const show = async (element: Element) => {
    await loadImages(element);
    element.removeAttribute("data-lazy-images");

    if (getComputedStyle(canvas).visibility === "visible")
      (element.closest("[data-map-sheet]") ?? element).animate(
        { opacity: [0, 1] },
        { duration: 200, easing: "ease-out" },
      );
  };

  if (atOnce) {
    await Promise.all(elements.map(show));
    return;
  }

  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);

        void show(target);
      }
    },
    { rootMargin: "250px" },
  );

  elements.forEach((element) => observer.observe(element));
}
