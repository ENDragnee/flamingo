import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { refetchLive, useOwnPaceQuery } from "./own-pace.client";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

/** A screen with a query of its own pace beside an ordinary one, each read taking `readMs()`. */
async function screenOf(readMs: () => number = () => 50) {
  const server = { value: 0 };
  const starts: number[] = [];
  let ordinaryReads = 0;
  const queryClient = new QueryClient();
  const { result, unmount } = renderHook(
    () => {
      useQuery({ queryKey: ["ordinary"], queryFn: () => (ordinaryReads += 1) });
      return useOwnPaceQuery({
        queryKey: ["paced"],
        queryFn: async () => {
          starts.push(Date.now());
          const { value } = server;
          await new Promise((resolve) => setTimeout(resolve, readMs()));
          return value;
        },
      }).data;
    },
    {
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      ),
    },
  );
  await pass(100);
  return {
    server,
    starts,
    unmount,
    shown: () => result.current,
    ordinaryReads: () => ordinaryReads,
    signal: () => act(() => void refetchLive(queryClient)),
  };
}

it("reads at most once every 3 seconds while signals keep coming, and ends with the last change", async () => {
  const { server, starts, shown, signal } = await screenOf();
  for (let i = 1; i <= 50; i += 1) {
    server.value = i;
    signal();
    await pass(200);
  }
  await pass(3_100);
  expect(shown()).toBe(50);
  const gaps = starts.slice(1).map((at, i) => at - starts[i]!);
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(3_000);
  // Ten seconds of signals were not put off until they stopped.
  expect(starts.length).toBeGreaterThanOrEqual(4);
});

it("reads at once for a signal after a quiet while", async () => {
  const { server, shown, signal } = await screenOf();
  await pass(10_000);
  server.value = 1;
  signal();
  await pass(100);
  expect(shown()).toBe(1);
});

it("reads every 60 seconds with no signal, and not once it is left", async () => {
  const { server, starts, shown, unmount } = await screenOf();
  server.value = 1;
  await pass(59_000);
  expect(starts).toHaveLength(1);
  await pass(1_100);
  expect(shown()).toBe(1);
  unmount();
  await pass(120_000);
  expect(starts).toHaveLength(2);
});

it("lets a slow read finish, then reads what was signalled during it", async () => {
  const { server, starts, shown, signal } = await screenOf(() => 4_000);
  await pass(5_000);
  signal();
  await pass(100);
  server.value = 1;
  signal();
  await pass(4_000);
  expect(shown()).toBe(0);
  expect(starts).toHaveLength(2);
  await pass(6_100);
  expect(shown()).toBe(1);
});

it("starts a read again that hangs", async () => {
  let readMs = 50;
  const { server, shown, signal } = await screenOf(() => readMs);
  await pass(5_000);
  readMs = 600_000;
  signal();
  await pass(100);
  readMs = 50;
  server.value = 1;
  signal();
  await pass(25_000);
  expect(shown()).toBe(1);
});

it("leaves the other queries as they were: each signal reads them", async () => {
  const { starts, ordinaryReads, signal } = await screenOf();
  signal();
  await pass(100);
  signal();
  await pass(100);
  expect(ordinaryReads()).toBe(3);
  expect(starts).toHaveLength(1);
});
