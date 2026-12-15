import { describe, expect, it } from "vitest";
import { jsonCodec, rawCodec } from "./codec";

interface Shape {
  id: string;
  count: number;
}

describe("jsonCodec", () => {
  it("round-trips a value", () => {
    const codec = jsonCodec<Shape>();
    const encoded = codec.encode({ id: "a", count: 1 });
    expect(codec.decode(encoded)).toEqual({ id: "a", count: 1 });
  });

  it("treats a different schema version as absent", () => {
    const written = jsonCodec<Shape>({ version: 1 }).encode({
      id: "a",
      count: 1,
    });
    expect(jsonCodec<Shape>({ version: 2 }).decode(written)).toBeUndefined();
  });

  it("treats corrupt bytes as absent rather than throwing", () => {
    expect(jsonCodec<Shape>().decode("{not json")).toBeUndefined();
    expect(jsonCodec<Shape>().decode('"no envelope"')).toBeUndefined();
  });

  it("treats a validator rejection as absent", () => {
    const codec = jsonCodec<Shape>({
      parse: (value) => {
        const shape = value as Shape;
        if (typeof shape.id !== "string") throw new Error("bad shape");
        return shape;
      },
    });

    const stale = jsonCodec<unknown>().encode({ id: 42 });
    expect(codec.decode(stale)).toBeUndefined();
  });
});

describe("rawCodec", () => {
  it("stores strings unwrapped", () => {
    expect(rawCodec.encode("token")).toBe("token");
    expect(rawCodec.decode("token")).toBe("token");
  });
});
