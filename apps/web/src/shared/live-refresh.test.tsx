import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { RealtimeEvent, RealtimeTopic } from "@waldo/contracts";
import type { ConnectionState } from "@waldo/realtime";
import type { ReactNode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { useLiveRefresh } from "./live-refresh.client";

const refresh = vi.fn();
vi.mock("next/navigation", () => {
  const router = { refresh: () => refresh() };
  return { useRouter: () => router };
});

/** The stream, as the test drives it. */
const stream = vi.hoisted(() => ({
  state: undefined as ((state: ConnectionState) => void) | undefined,
}));
vi.mock("@waldo/realtime/sse-browser", () => ({
  createSseSubscriber: () => ({
    subscribe: (
      _topics: readonly RealtimeTopic[],
      _onEvent: (topic: RealtimeTopic, event: RealtimeEvent) => void,
      onState: (state: ConnectionState) => void,
    ) => {
      stream.state = onState;
      return () => {};
    },
  }),
}));

afterEach(() => vi.unstubAllGlobals());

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
