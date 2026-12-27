/** Images held back until needed. SVG images have no loading="lazy", so theirs
 * wait in data-href (an <img>'s in data-src). */

/** Load every image held back within an element. */
export function loadImages(root: Element) {
  root.querySelectorAll<HTMLImageElement>("img[data-src]").forEach((image) => {
    image.src = image.dataset.src!;
    delete image.dataset.src;
  });

  root
    .querySelectorAll<SVGImageElement>("image[data-href]")
    .forEach((image) => {
      image.setAttribute("href", image.dataset.href!);
      delete image.dataset.href;
    });
}

/** Load each [data-lazy-images] element's images as it nears the screen. */
export function initializeLazyImages(canvas: HTMLElement) {
  const observer = new IntersectionObserver(
    (entries) => {
      for (const { isIntersecting, target } of entries) {
        if (!isIntersecting) continue;
        observer.unobserve(target);
        loadImages(target);
      }
    },
    { rootMargin: "250px" },
  );

  canvas
    .querySelectorAll("[data-lazy-images]")
    .forEach((element) => observer.observe(element));
}
