import { Box } from 'lucide-react'

import { t } from '../../i18n'

import { BillingButton, CARD } from './BillingParts'

import type { OpenBilling } from './billing'

/**
 * A +2 vCPU Cerin Box on its own Checkout. With a plan it is the member rate and stacks into the
 * team's vCPU; without one it is a standalone box, and the note says what a plan saves.
 */
export function ExtraBoxCard({ billing, member }: { billing: OpenBilling; member: boolean }) {
  return (
    <section className={CARD}>
      <h2 className="flex items-center gap-2 font-semibold text-main">
        <Box size={15} className="text-secondary" />
        {member
          ? t('Need a stronger box or more capacity?')
          : t('Just want a cloud Cerin Box without a plan?')}
      </h2>
      <p className="text-secondary">
        {member
          ? t(
              "Each extra box adds 2 vCPU to your team's pool, so Starter plus one extra box runs a 4 vCPU Medium box.",
            )
          : t('One 2 vCPU Cerin Box running 24/7, billed monthly. No plan needed.')}
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <BillingButton
          billing={billing}
          target={member ? 'cerin_box_addon_2vcpu_monthly' : 'cerin_box_standalone_2vcpu_monthly'}
        >
          {member
            ? t('Add +2 vCPU box · $15/mo (member rate)')
            : t('Buy standalone 2 vCPU box · $20/mo')}
        </BillingButton>
        {!member && (
          <span className="text-[12px] text-tertiary">
            {t('Save 25% ($15/mo) on extra boxes with any monthly plan.')}
          </span>
        )}
      </div>
    </section>
  )
}
