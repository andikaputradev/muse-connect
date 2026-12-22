import { useCallback, useEffect, useRef, useState } from "react";

/** Keep the last confirmed read visible while revalidating it. A successful
 * mutation invalidates any read that started before that mutation settled.
 * Disabled resources stay idle until their first enabled render. */
export interface Resource<T> {
  data: T | undefined;
  error: unknown;
  loading: boolean;
  updatedAt: number | undefined;
  refresh: () => Promise<void>;
  update: (apply: (value: T | undefined) => T | undefined) => void;
}

export function useResource<T>(read: (signal: AbortSignal) => Promise<T>, enabled = true, initial?: T): Resource<T> {
  const [data, setData] = useState<T | undefined>(initial);
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(initial === undefined);
  const [updatedAt, setUpdatedAt] = useState<number>();
  const inFlight = useRef<AbortController>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    inFlight.current?.abort();
    const controller = new AbortController();
    inFlight.current = controller;
    setLoading(true);
    setError(undefined);
    try {
      const value = await read(controller.signal);
      if (controller.signal.aborted) return;
      setData(value);
      setUpdatedAt(Date.now());
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, [enabled, read]);

  const update = useCallback((apply: (value: T | undefined) => T | undefined) => {
    inFlight.current?.abort();
    setLoading(false);
    setData(apply);
  }, []);

  const hasInitial = useRef(initial !== undefined);
  useEffect(() => {
    if (hasInitial.current) { hasInitial.current = false; return; }
    void refresh();
    return () => inFlight.current?.abort();
  }, [refresh]);

  return { data, error, loading: enabled && loading, updatedAt, refresh, update };
}

