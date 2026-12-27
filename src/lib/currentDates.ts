/** Dates that stay current on a static page: written at build time, then
 * brought up to date in the browser. All by the calendar in India. */

/** Today, as YYYY-MM-DD. */
const today = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(
    new Date(),
  );

/** Whole years from a YYYY-MM-DD date to today. */
export const yearsSince = (date: string) => {
  const now = today();
  const years = Number(now.slice(0, 4)) - Number(date.slice(0, 4));
  return now.slice(5) < date.slice(5) ? years - 1 : years;
};

export function updateDates() {
  document
    .querySelectorAll<HTMLElement>("[data-years-since]")
    .forEach((element) => {
      element.textContent = String(yearsSince(element.dataset.yearsSince!));
    });
}
