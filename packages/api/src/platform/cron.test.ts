import { fixedClock } from "@waldo/shared";
import { describe, expect, it } from "vitest";
import { createApp } from "../app";

/** `/api/cron/{job}` (task 9.2): the secret, the job names, the answer. */

const SECRET = "a-cron-secret-that-is-at-least-32-characters";
let runs = 0;
const jobs = {
  cleanup: async () => {
    runs += 1;
    return { ran: true, notifications: 2 };
  },
};
const clock = fixedClock("2026-12-26T03:00:00Z");
const { app } = createApp({ clock, cron: { secret: SECRET, jobs } });

const run = (path: string, authorization?: string, method = "GET") =>
  app.request(path, { method, headers: authorization ? { authorization } : {} });

describe("/api/cron/{job}", () => {
  it("runs the job for the scheduler's secret, by GET or POST", async () => {
    const response = await run("/api/cron/cleanup", `Bearer ${SECRET}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ran: true, notifications: 2 } });
    expect((await run("/api/cron/cleanup", `Bearer ${SECRET}`, "POST")).status).toBe(200);
    expect(runs).toBe(2);
  });

  it("refuses a missing or wrong secret with 401, without running", async () => {
    const before = runs;
    expect((await run("/api/cron/cleanup")).status).toBe(401);
    expect((await run("/api/cron/cleanup", "Bearer wrong")).status).toBe(401);
    expect((await run("/api/cron/cleanup", SECRET)).status).toBe(401);
    expect(runs).toBe(before);
  });

  it("answers 404 for a job it does not have", async () => {
    expect((await run("/api/cron/charges-sweep", `Bearer ${SECRET}`)).status).toBe(404);
    expect((await run("/api/cron/toString", `Bearer ${SECRET}`)).status).toBe(404);
  });

  it("answers 503 when no secret is set", async () => {
    const unset = createApp({ clock, cron: { secret: undefined, jobs } }).app;
    const response = await unset.request("/api/cron/cleanup", {
      headers: { authorization: "Bearer " },
    });
    expect(response.status).toBe(503);
  });
});
