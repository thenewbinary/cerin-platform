const EVENT = 'cerin:dashboards-changed'

/** Tells every open dashboard list that `teamId` gained or lost a dashboard outside it. */
export function notifyDashboardsChanged(teamId: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: teamId }))
}

/** Calls `changed` when `teamId`'s dashboards changed; returns the unsubscribe. */
export function onDashboardsChanged(teamId: string, changed: () => void) {
  const listener = (event: Event) => {
    if ((event as CustomEvent<string>).detail === teamId) changed()
  }

  window.addEventListener(EVENT, listener)

  return () => window.removeEventListener(EVENT, listener)
}
