export interface SingleFlightGuard {
  isPending(): boolean;
  run<T>(task: () => Promise<T>): Promise<T | undefined>;
}

/**
 * Synchronous single-flight lock for non-idempotent UI mutations.
 * Drops duplicate triggers immediately even before React re-renders disabled buttons.
 */
export function createSingleFlightGuard(): SingleFlightGuard {
  let pending = false;
  return {
    isPending: () => pending,
    run: async <T>(task: () => Promise<T>): Promise<T | undefined> => {
      if (pending) return undefined;
      pending = true;
      try {
        return await task();
      } finally {
        pending = false;
      }
    },
  };
}
