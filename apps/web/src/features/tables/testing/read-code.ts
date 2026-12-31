import { decodeQR } from "qr/decode.js";

/** How many image dots a square of the code is drawn with. */
const DOTS = 6;

/**
 * What a phone reads from a code as it is drawn: the SVG is painted dot by
 * dot, dark on white, and given to a QR reader. It knows only the commands
 * that a drawing of filled rectangles uses, and refuses any other.
 */
export function readCode(image: string): string {
  const svg = new DOMParser().parseFromString(
    decodeURIComponent(image.replace("data:image/svg+xml,", "")),
    "image/svg+xml",
  ).documentElement;
  const size = Number(svg.getAttribute("viewBox")?.split(" ")[2]);
  const width = size * DOTS;
  const data = new Uint8ClampedArray(width * width * 4).fill(255);
  for (const path of svg.querySelectorAll("path")) {
    for (const { left, top, right, bottom } of rectangles(path.getAttribute("d") ?? "")) {
      for (let y = top * DOTS; y < bottom * DOTS; y += 1) {
        for (let x = left * DOTS; x < right * DOTS; x += 1) {
          data.fill(0, (y * width + x) * 4, (y * width + x) * 4 + 3);
        }
      }
    }
  }
  return decodeQR({ width, height: width, data });
}

function rectangles(d: string) {
  const found: { left: number; top: number; right: number; bottom: number }[] = [];
  let [x, y] = [0, 0];
  let points: [number, number][] = [];
  for (const [, command = "", rest = ""] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const [a = 0, b = 0] = (rest.match(/-?\d+/g) ?? []).map(Number);
    if (command === "M") [x, y] = [a, b];
    else if (command === "m") [x, y] = [x + a, y + b];
    else if (command === "H") x = a;
    else if (command === "h") x += a;
    else if (command === "V") y = a;
    else if (command === "v") y += a;
    else if (command.toLowerCase() === "z") {
      const [xs, ys] = [points.map((point) => point[0]), points.map((point) => point[1])];
      found.push({
        left: Math.min(...xs),
        top: Math.min(...ys),
        right: Math.max(...xs),
        bottom: Math.max(...ys),
      });
      [x, y] = points[0] ?? [0, 0];
      points = [];
      continue;
    } else throw new Error(`Cannot paint the path command ${command}`);
    points.push([x, y]);
  }
  return found;
}
