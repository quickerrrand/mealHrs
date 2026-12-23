/** In-app "Reduce motion" preference, kept on this device and mirrored to <html data-reduce-motion>. */
export const REDUCE_MOTION_KEY = "mealhrs-reduce-motion";

export function readMotionPreference(): boolean {
  try {
    return typeof window !== "undefined" && window.localStorage.getItem(REDUCE_MOTION_KEY) === "true";
  } catch {
    return false;
  }
}

export function applyMotionPreference(reduce: boolean) {
  if (typeof document === "undefined") return;
  if (reduce) document.documentElement.dataset.reduceMotion = "true";
  else delete document.documentElement.dataset.reduceMotion;
}

const listeners = new Set<() => void>();

/** For useSyncExternalStore: re-render when the preference changes on this page. */
export function subscribeMotionPreference(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function setMotionPreference(reduce: boolean) {
  try {
    window.localStorage.setItem(REDUCE_MOTION_KEY, String(reduce));
  } catch {
    // Storage can be unavailable (private mode); the attribute still applies for this visit.
  }
  applyMotionPreference(reduce);
  listeners.forEach((listener) => listener());
}

/** True when the OS asks for reduced motion or the visitor turned it on in Settings. */
export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return true;
  const media = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return media || readMotionPreference() || document.documentElement.dataset.reduceMotion === "true";
}
