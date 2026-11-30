import * as React from "react"

// Keep the persistent rail for laptop/desktop widths. Tablet portrait and
// landscape use the off-canvas drawer so the content never loses 16rem.
const MOBILE_BREAKPOINT = 1024

function subscribe(onChange) {
  const mql = window.matchMedia(`(max-width: ${MOBILE_BREAKPOINT - 1}px)`)
  mql.addEventListener("change", onChange)
  return () => mql.removeEventListener("change", onChange)
}

const isMobileNow = () => window.innerWidth < MOBILE_BREAKPOINT
const isMobileOnServer = () => true

export function useIsMobile() {
  return React.useSyncExternalStore(subscribe, isMobileNow, isMobileOnServer)
}
