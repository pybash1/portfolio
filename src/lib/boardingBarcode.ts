import { drawingSVG, pdf417 } from "bwip-js/generic";

/** The boarding pass's PDF417 for a flight on a YYYY-MM-DD date. */
export function boardingBarcode(date: string) {
  const dayOfYear =
    (Date.parse(date) - Date.parse(`${date.slice(0, 4)}-01-01`)) / 86_400_000 +
    1;

  // IATA boarding pass data (BCBP, one leg), matching the printed fields:
  // name, booking ref, route, flight, day of year, cabin, seat, sequence, status.
  const text = [
    "M1",
    "MITRA/ANANJAN".padEnd(20),
    "E",
    "STOPSPY",
    "CCUIXZ",
    "NO".padEnd(3),
    "6967".padEnd(5),
    String(dayOfYear).padStart(3, "0"),
    "Y",
    "069D",
    "0069".padEnd(5),
    "5",
    "00",
    // Security block from the original pass: version, type, length, signature.
    "^460",
    "MEYCIQCVO0tf7W73CR6SBkqcP1CDah042TbIKzmrI+m99MkbOgIhAOk8p9M9trpFyP8+qvfBz9bBPrsR7lsR7pH97E7C7gm8",
  ].join("");

  // Held in a const because bwip-js's types omit the PDF417-only options.
  const options = { bcid: "pdf417", text, columns: 12, eclevel: 4, scale: 1 };
  const svg = pdf417(options, drawingSVG());
  const [, width, height] = svg.match(/viewBox="0 0 (\d+) (\d+)"/) ?? [];
  const path = svg.match(/ d="([^"]+)"/)?.[1];
  if (!width || !height || !path) throw new Error("No barcode generated");

  return { path, width: Number(width), height: Number(height) };
}
