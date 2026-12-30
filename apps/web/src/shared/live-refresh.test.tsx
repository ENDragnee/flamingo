import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import type { ConnectionState } from "@waldo/realtime";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useLiveRefresh } from "./live-refresh.client";

const refresh = vi.fn();
vi.mock("next/navigation", () => {
  const router = { refresh: () => refresh() };
  return { useRouter: () => router };
});

/** The stream, as the test drives it. */
const stream = vi.hoisted(() => ({
  state: undefined as ((state: ConnectionState) => void) | undefined,
  signal: undefined as ((topic: RealtimeTopic, event: RealtimeEvent) => void) | undefined,
}));
vi.mock("@waldo/realtime/sse-browser", () => ({
  createSseSubscriber: () => ({
    subscribe: (
      _topics: readonly RealtimeTopic[],
      onEvent: (topic: RealtimeTopic, event: RealtimeEvent) => void,
      onState: (state: ConnectionState) => void,
    ) => {
      stream.state = onState;
      stream.signal = onEvent;
      return () => {};
    },
  }),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

it("reads the lists again each time it is connected, the first time included", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ transport: "sse", token: "t" }));
  const queryClient = new QueryClient();
  const invalidated = vi.spyOn(queryClient, "invalidateQueries");
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useLiveRefresh(["floor"]), { wrapper });
  await waitFor(() => expect(stream.state).toBeDefined());
  expect(invalidated).not.toHaveBeenCalled();

  // What was signalled between the first read and now never reached this page.
  act(() => stream.state!("connected"));
  expect(result.current).toBe("connected");
  expect(invalidated).toHaveBeenCalledTimes(1);
  // The page itself was drawn a moment ago.
  expect(refresh).not.toHaveBeenCalled();

  act(() => stream.state!("disconnected"));
  expect(invalidated).toHaveBeenCalledTimes(1);
  act(() => stream.state!("connected"));
  expect(invalidated).toHaveBeenCalledTimes(2);
  expect(refresh).toHaveBeenCalledTimes(1);
});

describe("on signals", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const signal = () => act(() => stream.signal!("bar", { type: "ticket.changed", id: "t" }));

  /**
   * A board on a server whose tickets are counted, with a read that takes
   * `readMs()`. Its first read and the one on connecting are done.
   */
  async function board(readMs: () => number) {
    const server = { tickets: 0, reads: 0 };
    vi.stubGlobal("fetch", async () => Response.json({ transport: "sse", token: "t" }));
    const queryClient = new QueryClient();
    const queryFn = async () => {
      server.reads += 1;
      const { tickets } = server;
      await new Promise((resolve) => setTimeout(resolve, readMs()));
      return tickets;
    };
    const { result } = renderHook(
      () => {
        useLiveRefresh(["bar"]);
        return useQuery({ queryKey: ["tickets"], queryFn, staleTime: Infinity }).data;
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        ),
      },
    );
    await pass(1_000);
    act(() => stream.state!("connected"));
    await pass(1_000);
    server.reads = 0;
    return { server, shown: () => result.current };
  }

  it("reads and redraws once for signals that arrive together", async () => {
    const { server, shown } = await board(() => 50);
    server.tickets = 1;
    signal();
    signal();
    await pass(500);
    expect(shown()).toBe(1);
    expect(server.reads).toBe(1);
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("follows signals that never pause for as long as they are gathered", async () => {
    const { server, shown } = await board(() => 10);
    for (let i = 1; i <= 20; i += 1) {
      server.tickets = i;
      signal();
      await pass(50);
    }
    // A second of signals 50 ms apart, and still no pause.
    expect(shown()).toBeGreaterThan(10);
  });

  it("lets a slow read finish while more signals arrive, then reads the last change", async () => {
    const { server, shown } = await board(() => 400);
    for (let i = 1; i <= 15; i += 1) {
      server.tickets = i;
      signal();
      await pass(200);
    }
    // Three seconds of signals 200 ms apart, each read taking 400 ms.
    expect(shown()).toBeGreaterThan(9);
    await pass(1_000);
    expect(shown()).toBe(15);
  });

  it("starts a read again that hangs, once another signal arrives", async () => {
    let readMs = 50;
    const { server, shown } = await board(() => readMs);
    readMs = 60_000;
    server.tickets = 1;
    signal();
    await pass(200);
    readMs = 50;
    server.tickets = 2;
    signal();
    await pass(2_500);
    expect(shown()).toBe(2);
  });
});
