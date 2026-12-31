/** Dates worked out at build time, by the calendar in India. */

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
