// What a guest picked or typed survives a reload (owner, 2026-12-02: "user
// selections/data should survive page reloads on the public sites as well"):
// the dates, rooms, room type and breakfast, and the booking form, kept in
// this browser's localStorage. A day later it is forgotten, and a finished
// booking clears the form at once, so the next person at a shared computer
// never finds someone else's details.
import { useEffect, useState } from "react";

const PREFIX = "fc_keep:";
const TTL_MS = 24 * 60 * 60 * 1000;

const store = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

/** A kept value, or undefined when there is none (or it is a day old). */
export function readStored(key) {
  const s = store();
  if (!s) return undefined;
  try {
    const saved = JSON.parse(s.getItem(PREFIX + key) || "null");
    if (!saved || typeof saved !== "object" || !("v" in saved)) return undefined;
    if (Date.now() - Number(saved.t || 0) > TTL_MS) {
      s.removeItem(PREFIX + key);
      return undefined;
    }
    return saved.v;
  } catch {
    return undefined;
  }
}

/**
 * useState that is kept across reloads. `check` may reject a kept value
 * (a check-in date now in the past), which falls back to `initial`.
 */
export function useStoredState(key, initial, check) {
  const [value, setValue] = useState(() => {
    const saved = readStored(key);
    if (saved !== undefined && (!check || check(saved))) return saved;
    return typeof initial === "function" ? initial() : initial;
  });
  useEffect(() => {
    const s = store();
    if (!s) return;
    try {
      s.setItem(PREFIX + key, JSON.stringify({ v: value, t: Date.now() }));
    } catch {
      // Full or blocked: it just isn't kept.
    }
  }, [key, value]);
  return [value, setValue];
}

/** Forgets kept values by key (after a booking goes through). */
export function clearStored(...keys) {
  const s = store();
  if (!s) return;
  for (const key of keys) {
    try {
      s.removeItem(PREFIX + key);
    } catch {
      // Nothing to forget.
    }
  }
}
