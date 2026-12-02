import { CloudLogo } from '../../CloudLogo'
import { MenuCheckboxItem } from '../../ui/menu'

import { isNativePersonalProvider } from '../../../types'
import { ServiceMark } from '../../../views/cloud/catalog-logo'
import { nameOf } from '../../../views/settings/personalCredentials'

import { OwnAccountLabel } from './OwnAccountLabel'
import { setPersonalOnly } from './personalIdentity'

import type { CredentialSelectorControl } from './credentialSections'
import type { OwnProvider } from './personalIdentity'
import type { PersonalCredentialProvider } from '../../../types'

function ProviderMark({ provider, name }: { provider: PersonalCredentialProvider; name?: string }) {
  return isNativePersonalProvider(provider) ? (
    <CloudLogo provider={provider} size={14} />
  ) : (
    <ServiceMark provider={provider} name={nameOf(provider, name)} size={14} />
  )
}

/** One provider of the member's own accounts: ticking it covers every account it has. */
export function OwnProviderRow({
  row,
  value,
  onChange,
}: {
  row: OwnProvider
  value: CredentialSelectorControl['value']
  onChange: CredentialSelectorControl['onChange']
}) {
  return (
    <MenuCheckboxItem
      checked={(value.personalCredentialIds ?? []).includes(row.provider)}
      onCheckedChange={(checked) => onChange(setPersonalOnly(value, row.provider, checked))}
    >
      <span className="flex min-w-0 items-center gap-2">
        <ProviderMark provider={row.provider} name={row.name} />
        <OwnAccountLabel
          provider={row.provider}
          name={row.name}
          accounts={row.logins.map((login) => ({ login }))}
          accountCount={row.accountCount}
        />
      </span>
    </MenuCheckboxItem>
  )
}
