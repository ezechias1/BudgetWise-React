import { useCallback, useRef } from 'react';

/**
 * Runs one save at a time. A "busy" state only takes effect after the tap
 * that set it, so two taps in the same instant both got through and saved
 * twice. The ref is checked and set synchronously, so the second tap is
 * dropped.
 */
export function useSingleFlight() {
  const running = useRef(false);
  return useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    if (running.current) return undefined;
    running.current = true;
    try {
      return await fn();
    } finally {
      running.current = false;
    }
  }, []);
}
