import { t } from '../../../i18n/index.ts'
import { isNativePersonalProvider } from '../../../types/personal-credentials.ts'

import type { AgentCredentialOptions, AgentCredentialSelection } from '../../../api'
import type {
  NativePersonalProvider,
  PersonalCredential,
  PersonalCredentialProvider,
} from '../../../types'

/** One selectable provider of the member's own accounts, however many accounts it has. */
export type OwnProvider = {
  provider: PersonalCredentialProvider
  name?: string
  /** The account labels the options carry (null labels left out). */
  logins: string[]
  accountCount: number
}

/** Catalog providers follow the native ones, by name, whichever catalog page is loaded. */
export function catalogOwnRows(own: OwnProvider[]): OwnProvider[] {
  return own
    .filter((row) => !isNativePersonalProvider(row.provider))
    .sort((a, b) => (a.name ?? '').localeCompare(b.name ?? ''))
}

/**
 * The member's own providers, once each, in the order the options list them. Newer backends send
 * one entry per provider with a count; older ones one entry per account. Either way a provider is
 * one row, one count and one Select all entry.
 */
export function ownProviders(options: Pick<AgentCredentialOptions, 'personalCredentials'>) {
  const byProvider = new Map<string, OwnProvider & { entries: number }>()

  for (const own of options.personalCredentials ?? []) {
    const row = byProvider.get(own.provider) ?? {
      provider: own.provider,
      logins: [],
      accountCount: 0,
      entries: 0,
    }

    row.entries += 1
    if (own.name && !row.name) row.name = own.name
    if (own.login && !row.logins.includes(own.login)) row.logins.push(own.login)
    row.accountCount = Math.max(row.accountCount, own.accountCount ?? 0, row.entries)
    byProvider.set(own.provider, row)
  }

  return [...byProvider.values()].map(({ entries: _entries, ...row }) => row)
}

/** The selection keys that are identity, own-account or "All" choices, not credential options. */
export type IdentityKey = 'teamIdentity' | 'personalCredentialIds' | 'allCredentials' | 'allDevices'

// Who the agent acts as on the team's binding of GitHub / Linear: the member, or
// the team. Not the member's own credential (personalCredentialIds), which is a
// row of its own. Like every row, it counts toward the N/M badge.
export type PersonalIdentityRow = {
  provider: PersonalCredentialProvider
  label: string
  checked: boolean
}

export function personalIdentityRow(
  provider: NativePersonalProvider,
  credentials: PersonalCredential[],
  value: AgentCredentialSelection,
): PersonalIdentityRow | null {
  const mine = credentials.filter((c) => c.provider === provider)
  const credential = mine.find((c) => c.login) ?? mine[0]

  // Connecting lives in Settings; the picker only offers an identity you have.
  if (!credential) return null

  return {
    provider,
    label: t('Team connection acts as you ({login})', {
      // Only GitHub and Linear carry an identity row, and both always name the account.
      login: credential.login ?? (provider === 'linear' ? 'Linear' : 'GitHub'),
    }),
    checked: !(value.teamIdentity ?? []).includes(provider),
  }
}

/** Ticked = act as the member (provider absent from teamIdentity). */
export function setPersonalIdentity(
  value: AgentCredentialSelection,
  provider: NativePersonalProvider,
  personal: boolean,
): AgentCredentialSelection {
  const rest = (value.teamIdentity ?? []).filter((p) => p !== provider)
  const teamIdentity = personal ? rest : [...rest, provider]

  return { ...value, teamIdentity }
}

// Identity and "All", not access: carried through normalize/prune untouched. An empty
// list is kept, not dropped: the backend reads a missing key as "keep what is stored".
// A missing "All" flag is off.
export function teamIdentityOf(
  value: Partial<AgentCredentialSelection> | null | undefined,
): Pick<AgentCredentialSelection, IdentityKey> {
  return {
    ...(value?.teamIdentity ? { teamIdentity: [...value.teamIdentity] } : {}),
    ...(value?.personalCredentialIds
      ? { personalCredentialIds: [...value.personalCredentialIds] }
      : {}),
    ...(value?.allCredentials ? { allCredentials: true } : {}),
    ...(value?.allDevices ? { allDevices: true } : {}),
  }
}

/** A pruned selection with `from`'s teamIdentity and own credentials carried over. */
export function keepTeamIdentity(
  pruned: Omit<AgentCredentialSelection, IdentityKey>,
  from: AgentCredentialSelection,
): AgentCredentialSelection {
  return { ...pruned, ...teamIdentityOf(from) }
}

/**
 * The member's own Personal Credential rows that Select all and the N/M badge count, as
 * drawn: the own credential, and under a team binding also the identity row
 * (ticked = the binding acts as the member).
 */
export function personalRows(options: AgentCredentialOptions, value: AgentCredentialSelection) {
  return ownProviders(options).flatMap(({ provider }) => {
    const own = {
      provider,
      identity: false,
      checked: (value.personalCredentialIds ?? []).includes(provider),
    }
    // Only GitHub and Linear have a team binding that can act as the member.
    const bound =
      (provider === 'github' && options.githubInstallations.length > 0) ||
      (provider === 'linear' && options.linearWorkspaces.length > 0)

    if (!bound) return [own]

    return [
      own,
      { provider, identity: true, checked: !(value.teamIdentity ?? []).includes(provider) },
    ]
  })
}

/**
 * Select all ticks every counted own row; Clear all unticks them and revokes every
 * own credential. Other providers' identity is kept.
 */
export function setAllPersonal(
  value: AgentCredentialSelection,
  rows: ReturnType<typeof personalRows>,
  select: boolean,
): Pick<AgentCredentialSelection, 'teamIdentity' | 'personalCredentialIds'> {
  const bound = rows.filter((row) => row.identity).map((row) => row.provider)
  const others = (value.teamIdentity ?? []).filter((p) => !bound.includes(p))

  return {
    // Only GitHub and Linear rows are ever identity rows.
    teamIdentity: select ? others : [...others, ...(bound as NativePersonalProvider[])],
    personalCredentialIds: select
      ? rows.filter((row) => !row.identity).map((row) => row.provider)
      : [],
  }
}

/** Ticked = this conversation may use the member's own credential of `provider`. */
export function setPersonalOnly(
  value: AgentCredentialSelection,
  provider: PersonalCredentialProvider,
  selected: boolean,
): AgentCredentialSelection {
  const rest = (value.personalCredentialIds ?? []).filter((p) => p !== provider)

  return { ...value, personalCredentialIds: selected ? [...rest, provider] : rest }
}
