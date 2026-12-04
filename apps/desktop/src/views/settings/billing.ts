import { useState } from 'react'

import { api } from '../../api.ts'
import { toast } from '../../components/ui/toast.ts'
import { t } from '../../i18n/index.ts'

/** Shown when the billing service can't be reached: opening billing must never fail silently. */
export const BILLING_UNREACHABLE = t("Couldn't reach billing. Try again later.")

/** A +2 vCPU Cerin Box bought on its own Checkout: at the member rate beside a plan, or standalone. */
export type ExtraBoxPlan = Parameters<typeof api.boxBillingExtraBoxPage>[1]

/** What a billing page opens: a `vcpus` plan's Checkout, an extra box's, or the portal (`0`). */
export type BillingTarget = number | ExtraBoxPlan

/** Opens Checkout for a `vcpus` plan or an extra box, or the portal without one; false when it couldn't. */
export async function openBilling(teamId: string, target?: BillingTarget): Promise<boolean> {
  try {
    const page =
      typeof target === 'string'
        ? await api.boxBillingExtraBoxPage(teamId, target)
        : await api.boxBillingPage(teamId, target)

    await api.appOpenExternal(page.url)

    return true
  } catch (error) {
    toast.apiError(t('Could not open billing'), error, { fallback: BILLING_UNREACHABLE })

    return false
  }
}

/** `openBilling` with the page being opened (a plan's vCPU, an extra box, `0` for the portal) while it is on its way. */
export function useOpenBilling(teamId: string, onOpened: () => void) {
  const [opening, setOpening] = useState<BillingTarget | null>(null)

  const open = (target?: BillingTarget) => {
    if (opening !== null) return
    setOpening(target ?? 0)
    void openBilling(teamId, target).then((opened) => {
      setOpening(null)
      if (opened) onOpened()
    })
  }

  return { opening, open }
}

export type OpenBilling = ReturnType<typeof useOpenBilling>
