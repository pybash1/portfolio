import { readFileSync, writeFileSync } from "node:fs";

const atlas = JSON.parse(
  readFileSync(
    new URL("../src/data/india-atlas.json", import.meta.url),
    "utf8",
  ),
);

const palette = [
  "#b8c38f",
  "#d7b77c",
  "#cc9788",
  "#bec8af",
  "#d6a975",
  "#b3c4ac",
  "#c6a3a0",
];

const northeastColors = {
  AR: "#c5977f",
  AS: "#b4bf8d",
  ML: "#c7b895",
  NL: "#bda3b9",
  MN: "#abc3c1",
  MZ: "#c79b8a",
  TR: "#d4b37a",
  SK: "#d3a18b",
};

// The map renders at 600 SVG units, so hundredth-unit coordinates add bytes
// without visible detail. Drawn at ten times the size, tenths are whole numbers:
// each point is written as its exact step from the last, and repeats dropped.
const compactPath = (path) => {
  let x = 0,
    y = 0;

  return path
    .match(/[MLZ][^MLZ]*/g)
    .map((command) => {
      if (command[0] === "Z") return "z";

      const [nextX, nextY] = command
        .slice(1)
        .match(/-?[\d.]+/g)
        .map((value) => Math.round(Number(value).toFixed(1) * 10));
      const step = `${nextX - x} ${nextY - y}`.replace(" -", "-");
      const absolute = `M${nextX} ${nextY}`;
      const moved = nextX !== x || nextY !== y;

      x = nextX;
      y = nextY;

      if (command[0] === "M") return absolute;
      return moved ? `l${step}` : "";
    })
    .join("")
    .replaceAll(
      /l([^lMz]+)((?:l[^lMz]+)+)/g,
      (_, first, rest) =>
        `l${first}${rest.replaceAll("l-", "-").replaceAll("l", " ")}`,
    );
};

const neighbors = atlas.neighbors
  .map((n) => `<path d="${compactPath(n.d)}"/>`)
  .join("");
const states = atlas.states
  .map((state, index) => {
    const fill =
      northeastColors[state.code] ??
      palette[(index * 3 + state.name.length) % palette.length];
    return `<path d="${compactPath(state.d)}" fill="${fill}"/>`;
  })
  .join("");
const rivers = atlas.rivers
  .map((r) => `<path d="${compactPath(r.d)}"/>`)
  .join("");

const svg = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 6000 6760">',
  '<g fill="#e0cc9c" fill-opacity=".7" stroke="#737456" stroke-width="8">',
  neighbors,
  "</g>",
  '<g fill-opacity=".9" stroke="#71694e" stroke-width="7.5" stroke-linejoin="round">',
  states,
  "</g>",
  '<g fill="none" stroke="#789998" stroke-width="7.5" opacity=".9">',
  rivers,
  "</g></svg>\n",
].join("");

writeFileSync(
  new URL("../public/maps/india-geography.svg", import.meta.url),
  svg,
);
