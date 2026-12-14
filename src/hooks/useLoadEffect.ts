import { useEffect } from 'react';

/**
 * Runs an async loader on mount and whenever the loader's identity changes.
 * Wrap the loader in useCallback with its inputs as dependencies. Use for
 * "fetch this screen's data" effects, where the loader sets its own
 * loading/error state.
 */
export function useLoadEffect(load: () => unknown): void {
  useEffect(() => {
    const run = load;
    void run();
  }, [load]);
}
