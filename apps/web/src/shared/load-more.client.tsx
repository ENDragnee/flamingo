"use client";

import { Button } from "@waldo/ui/components/button";
import { useEffect, useRef } from "react";

/**
 * "Load more" may go once pressed, so the focus moves to the first row it
 * brought: to the row's button, or to the row itself (`tabIndex={-1}`).
 */
export function useFocusOnMore(count: number, refusal: string | null) {
  const list = useRef<HTMLOListElement>(null);
  const focusAt = useRef<number | null>(null);
  useEffect(() => {
    if (refusal) focusAt.current = null;
    const at = focusAt.current;
    if (at === null || count <= at) return;
    focusAt.current = null;
    const row = list.current?.children[at] as HTMLElement | undefined;
    (row?.querySelector("button") ?? row)?.focus();
  }, [count, refusal]);
  return {
    /** The list whose children are the rows. */
    list,
    /** More rows were asked for. */
    expect: () => {
      focusAt.current = count;
    },
    /** The rows to come are another list's. */
    forget: () => {
      focusAt.current = null;
    },
  };
}

interface LoadMoreProps {
  hasMore: boolean;
  loading: boolean;
  /** Why the next page did not come. */
  refusal: string | null;
  onLoad: () => void;
}

/** The next page of a list, asked for by its reader. */
export function LoadMore({ hasMore, loading, refusal, onLoad }: LoadMoreProps) {
  return (
    <>
      {refusal && !loading && (
        <p role="alert" className="font-medium text-destructive">
          {refusal}
        </p>
      )}
      {hasMore && (
        <Button
          type="button"
          variant="outline"
          className="self-center"
          disabled={loading}
          onClick={onLoad}
        >
          {loading ? "Loading…" : "Load more"}
        </Button>
      )}
    </>
  );
}
