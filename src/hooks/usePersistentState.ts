import { useCallback, useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const STORAGE_PREFIX = 'st1:v1:';

/**
 * useState persisted to localStorage. `sanitize` validates untrusted stored
 * JSON (and falls back to a valid value). Storage failures are non-fatal.
 */
export function usePersistentState<T>(
  key: string,
  fallback: T,
  sanitize?: (raw: unknown) => T,
): [T, Dispatch<SetStateAction<T>>] {
  const storageKey = `${STORAGE_PREFIX}${key}`;

  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw !== null) {
        const parsed: unknown = JSON.parse(raw);
        return sanitize ? sanitize(parsed) : (parsed as T);
      }
    } catch {
      /* storage disabled or corrupted JSON */
    }
    return fallback;
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(value));
    } catch {
      /* quota exceeded / private mode */
    }
  }, [storageKey, value]);

  const update = useCallback<Dispatch<SetStateAction<T>>>((action) => {
    setValue(action);
  }, []);

  return [value, update];
}
