"use client";

import { useSyncExternalStore, useCallback } from "react";

const HIDE_READ_KEY = "uma_hide_read_feed_v1";
const HIDE_READ_EVENT = "uma_hide_read_updated";

function subscribe(callback: () => void) {
  window.addEventListener("storage", callback);
  window.addEventListener(HIDE_READ_EVENT, callback);
  return () => {
    window.removeEventListener("storage", callback);
    window.removeEventListener(HIDE_READ_EVENT, callback);
  };
}

function getSnapshot(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(HIDE_READ_KEY) === "1";
  } catch {
    return false;
  }
}

function getServerSnapshot(): boolean {
  return false;
}

export function useHideReadPreference() {
  const hideRead = useSyncExternalStore(
    subscribe,
    getSnapshot,
    getServerSnapshot,
  );

  const setHideRead = useCallback((next: boolean) => {
    try {
      window.localStorage.setItem(HIDE_READ_KEY, next ? "1" : "0");
      window.dispatchEvent(new Event(HIDE_READ_EVENT));
    } catch {
      // ignore storage failures
    }
  }, []);

  const toggleHideRead = useCallback(() => {
    setHideRead(!getSnapshot());
  }, [setHideRead]);

  return { hideRead, setHideRead, toggleHideRead };
}
