/** Dates that stay current on a static page: written at build time, then
 * brought up to date in the browser. All by the calendar in India. */

/** Today, as YYYY-MM-DD. */
export const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

/** Whole years from a YYYY-MM-DD date to today. */
export const yearsSince = (date: string) => {
  const now = today();
  const years = Number(now.slice(0, 4)) - Number(date.slice(0, 4));
  return now.slice(5) < date.slice(5) ? years - 1 : years;
};

/** As printed on a boarding pass: 27 DEC. */
export const flightDate = (date: string) => {
  const month = new Date(date).toLocaleString("en-US", {
    month: "short",
    timeZone: "UTC",
  });

  return `${date.slice(8)} ${month.toUpperCase()}`;
};

export function updateDates() {
  document
    .querySelectorAll<HTMLElement>("[data-years-since]")
    .forEach((element) => {
      element.textContent = String(yearsSince(element.dataset.yearsSince!));
    });

  const date = today();

  document
    .querySelectorAll<SVGElement>("[data-flight-day]")
    .forEach(async (pass) => {
      if (pass.dataset.flightDay === date) return;

      pass.querySelectorAll("[data-flight-date]").forEach((element) => {
        element.textContent = flightDate(date);
      });

      // The barcode holds the date too; its encoder loads only when needed.
      try {
        const { boardingBarcode } = await import("./boardingBarcode");
        pass
          .querySelector("[data-flight-barcode]")
          ?.setAttribute("d", boardingBarcode(date).path);
      } catch {
        /* The pass keeps the barcode it was built with. */
      }
    });
}
