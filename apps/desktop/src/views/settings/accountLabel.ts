import { locale, t } from '../../i18n/index.ts'

/** An account the service named no label for: when it was connected keeps several apart. */
export function unnamedAccountLabel(connectedAt: string): string {
  const date = new Date(connectedAt)

  return Number.isNaN(date.getTime())
    ? t('Connected')
    : t('Connected on {date}', { date: date.toLocaleDateString(locale) })
}
