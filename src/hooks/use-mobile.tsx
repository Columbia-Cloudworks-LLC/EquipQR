import * as React from "react"

const MOBILE_BREAKPOINT = 768

const getServerSnapshot = () => false

function getSnapshot(query: string) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false
  }
  return window.matchMedia(query).matches
}

function subscribe(query: string, callback: () => void) {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return () => undefined
  }
  const mql = window.matchMedia(query)
  mql.addEventListener("change", callback)
  return () => mql.removeEventListener("change", callback)
}

/**
 * Returns true when viewport width is below the given breakpoint (768px by default).
 * Uses useSyncExternalStore so the value is correct on the first client render
 * (avoids the initial false that occurred with useState + useEffect), preventing
 * mobile users from briefly seeing desktop-only UI (e.g. dashboard edit-mode toggle).
 */
export function useIsMobile(breakpoint = MOBILE_BREAKPOINT) {
  const query = `(max-width: ${breakpoint - 1}px)`
  const listen = React.useCallback((callback: () => void) => subscribe(query, callback), [query])
  return React.useSyncExternalStore(listen, () => getSnapshot(query), getServerSnapshot)
}
