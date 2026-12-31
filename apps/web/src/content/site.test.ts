import { existsSync } from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { SITE_AREAS } from "./site";

it.each(Object.values(SITE_AREAS))("has the photo of $title, with words for it", ({ photo }) => {
  expect(existsSync(path.join(process.cwd(), "public", photo.src))).toBe(true);
  expect(photo.alt).not.toBe("");
});
