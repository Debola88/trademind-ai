"use client";

import { useCallback, useEffect, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

export function useLocalStorageState<T>(
  key: string,
  initialValue: T,
  isValid: (value: unknown) => value is T,
): [T, Dispatch<SetStateAction<T>>, string | null] {
  const [value, setValue] = useState(initialValue);
  const [initialized, setInitialized] = useState(false);
  const [writeRequested, setWriteRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const updateValue = useCallback<Dispatch<SetStateAction<T>>>((nextValue) => {
    setValue(nextValue);
    setWriteRequested(true);
  }, []);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved !== null) {
        const parsed: unknown = JSON.parse(saved);
        if (!isValid(parsed)) {
          throw new Error("Saved data has an unsupported format.");
        }
        setValue(parsed);
      }
      setInitialized(true);
    } catch (caught) {
      setError(
        `Could not load saved data for ${key}: ${
          caught instanceof Error ? caught.message : "storage is unavailable"
        }`,
      );
    }
  }, [isValid, key]);

  useEffect(() => {
    if (!initialized && !writeRequested) {
      return;
    }

    try {
      window.localStorage.setItem(key, JSON.stringify(value));
      setInitialized(true);
      setError(null);
    } catch (caught) {
      setError(
        `Could not save ${key}: ${
          caught instanceof Error ? caught.message : "storage is unavailable"
        }`,
      );
    }
  }, [initialized, key, value, writeRequested]);

  return [value, updateValue, error];
}
