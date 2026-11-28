import { ArrowUpRight } from 'lucide-react'

import { Modal } from '../../components/Modal.tsx'
import { t } from '../../i18n/index.ts'

import type { HomeActivityReading } from './homeCalendarTypes.ts'
import type { useBusinessHome } from './useBusinessHome.ts'

type Props = {
  feed: ReturnType<typeof useBusinessHome>
  activeDays: HomeActivityReading['days']
  teamId: string
  detail: 'sources' | 'activity' | null
  onClose: () => void
  onOpenConnectors: () => void
}
export function HomeDetails({
  feed,
  activeDays,
  teamId,
  detail,
  onClose,
  onOpenConnectors,
}: Props) {
  const inventory = feed.connectors.isError
    ? []
    : Object.entries(feed.connectors.data ?? {}).flatMap(([provider, value]) =>
        Array.isArray(value) && value.length ? [{ name: provider, count: value.length }] : [],
      )
  const personal = feed.personal.isError
    ? []
    : (feed.personal.data ?? []).filter(
        (credential) => !credential.teamId || credential.teamId === teamId,
      )

  return (
    <Modal
      open={detail !== null}
      onClose={onClose}
      title={detail === 'activity' ? t('Agent activity') : t('Sources')}
      width={620}
    >
      <div className="business-home-details">
        {detail === 'activity' ? (
          <>
            <p>
              {t(
                'Distinct conversations active each day, based on transcript turns in your time zone. Updated every five minutes. This measures activity, not completed tasks.',
              )}
            </p>
            {feed.activity.data?.capped && (
              <p role="status">
                {t('Partial history: showing the most recent 2,000 conversations.')}
              </p>
            )}
            {feed.activity.isError ? (
              <p>{t('Execution history could not refresh.')}</p>
            ) : (
              <table>
                <thead>
                  <tr>
                    <th>{t('Date')}</th>
                    <th>{t('Active conversations')}</th>
                  </tr>
                </thead>
                <tbody>
                  {activeDays.map((day) => (
                    <tr key={day.date}>
                      <td>{day.date}</td>
                      <td>{day.active}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </>
        ) : (
          <>
            <p>
              {t(
                'Connections listed here are registered in Cerin. Registration alone does not confirm source access. Charts show the timestamp of their last successful read.',
              )}
            </p>
            <h3>{t('Team connections')}</h3>
            {feed.connectors.isError ? (
              <p role="status">{t('Could not refresh connections.')}</p>
            ) : (
              inventory.map((item) => (
                <div className="business-home-source" key={item.name}>
                  <strong>{item.name}</strong>
                  <span>{item.count}</span>
                </div>
              ))
            )}
            <h3>{t('Your accounts')}</h3>
            {feed.personal.isError ? (
              <p role="status">{t('Could not refresh your accounts.')}</p>
            ) : (
              personal.map((item) => (
                <div className="business-home-source" key={item.id}>
                  <strong>{item.provider}</strong>
                  <span>{item.login}</span>
                </div>
              ))
            )}
            <h3>{t('Live reads')}</h3>
            {[
              { name: t('Monitoring'), query: feed.monitoring },
              { name: t('Schedules'), query: feed.triggers },
              { name: t('Calendar'), query: feed.calendar },
              { name: t('Business dashboards'), query: feed.dashboards },
              ...feed.servers.map((query, i) => ({
                name: `Hetzner · ${feed.accounts[i].label}`,
                query,
              })),
            ].map(({ name: source, query }) => (
              <div className="business-home-source" key={source}>
                <strong>{source}</strong>
                <span>
                  {query.isError
                    ? t('Read failed · check access')
                    : query.isPending
                      ? t('Loading…')
                      : `${t('Checked')} ${new Date(query.dataUpdatedAt).toLocaleTimeString()}`}
                </span>
              </div>
            ))}
            {!feed.calendar.isError &&
              feed.calendar.data?.sources.map((source) => (
                <div className="business-home-source" key={source.id}>
                  <strong>{source.account}</strong>
                  <span>
                    {source.state === 'failed'
                      ? t('Calendar read failed · check sign-in')
                      : source.checkedAt
                        ? `${t('Checked')} ${new Date(source.checkedAt).toLocaleTimeString()}`
                        : t('Awaiting data')}
                  </span>
                </div>
              ))}
            {!feed.monitoring.isError &&
              feed.monitoring.data?.providerErrors.map((error) => (
                <p role="status" key={`${error.provider}:${error.integrationId}`}>
                  {error.integrationLabel}: {t('Read failed')}
                </p>
              ))}
            <button
              type="button"
              onClick={() => {
                onClose()
                onOpenConnectors()
              }}
            >
              {t('Manage connections')} <ArrowUpRight size={14} />
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
