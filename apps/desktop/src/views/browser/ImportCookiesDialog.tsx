import { useEffect, useState } from 'react'

import { api } from '../../api'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { useBrowserProfiles } from '../../hooks/useBrowserProfiles'
import { t } from '../../i18n'
import { chromeProblem, importReceipt, sourceName } from '../../lib/browserCookieImport'
import { profileName } from '../../lib/browserProfiles'

import type {
  BrowserCookieSource,
  BrowserCookieSourceCandidate,
  BrowserErrorCode,
} from '../../api/browser-profiles'
import type { ImportReceipt } from '../../lib/browserCookieImport'

type Step =
  | { kind: 'form' }
  | { kind: 'importing'; canceling: boolean }
  | { kind: 'receipt'; receipt: ImportReceipt }

const NOTE = 'text-[12px] leading-5 text-secondary'

/**
 * Copies cookies from Chrome, a Safari cookie file or an exported cookie file
 * into one profile. Main reads the source and opens any file picker; this
 * dialog only ever sees counts and outcome codes. Mount it to open it.
 */
export function ImportCookiesDialog({
  profileId,
  onClose,
}: {
  /** The tab's profile, which the destination starts on. */
  profileId: string
  onClose: () => void
}) {
  const catalog = useBrowserProfiles()
  const active =
    catalog.status === 'ready' ? catalog.profiles.filter((p) => p.state === 'active') : []
  const [source, setSource] = useState<BrowserCookieSource>('chrome')
  const [destination, setDestination] = useState(profileId)
  const [candidates, setCandidates] = useState<BrowserCookieSourceCandidate[] | null>(null)
  const [chromeError, setChromeError] = useState<BrowserErrorCode | null>(null)
  const [candidateId, setCandidateId] = useState<string | null>(null)
  const [step, setStep] = useState<Step>({ kind: 'form' })
  const target = active.find((p) => p.id === destination)
  const targetName = target ? profileName(target) : ''
  const candidate = candidates?.find((c) => c.id === candidateId)

  useEffect(() => {
    if (source !== 'chrome') return
    let live = true

    api.browserCookieSources('chrome').then(
      (answer) => {
        if (!live) return
        if (!answer.ok) {
          setChromeError(answer.error.code)
          setCandidates([])

          return
        }
        setChromeError(null)
        setCandidates(answer.value)
        setCandidateId(
          (current) =>
            answer.value.find((c) => c.id === current)?.id ??
            answer.value.find((c) => c.available)?.id ??
            answer.value[0]?.id ??
            null,
        )
      },
      () => {
        if (live) setChromeError('source-unavailable')
      },
    )

    return () => {
      live = false
    }
  }, [source])

  const run = async () => {
    if (!target) return
    setStep({ kind: 'importing', canceling: false })
    try {
      const answer = await api.browserCookieImport({
        profileId: target.id,
        source,
        ...(source === 'chrome' && candidateId ? { sourceCandidateId: candidateId } : {}),
      })

      setStep({ kind: 'receipt', receipt: importReceipt(answer, source, targetName) })
    } catch (error) {
      setStep({ kind: 'form' })
      toast.apiError(
        t('Could not import cookies from {source}. Nothing was added to {profile}.', {
          source: sourceName(source),
          profile: targetName,
        }),
        error,
      )
    }
  }

  const cancel = () => {
    if (!target) return
    setStep({ kind: 'importing', canceling: true })
    void api.browserCookieImportCancel(target.id).catch(() => {})
  }

  const chromeBlocked =
    source === 'chrome' &&
    (chromeError !== null || !candidates || candidates.length === 0 || !candidate?.available)
  const confirmLabel =
    source === 'safari'
      ? t('Choose Safari file')
      : source === 'file'
        ? t('Choose file')
        : t('Import into {profile}', { profile: targetName })
  const importing = step.kind === 'importing'

  const footer =
    step.kind === 'receipt' ? (
      <div className="flex justify-end gap-2 px-5 py-3">
        {step.receipt.footer !== 'done' && (
          <Button variant="secondary" size="sm" onClick={onClose}>
            {t('Done')}
          </Button>
        )}
        {step.receipt.footer === 'done' ? (
          <Button size="sm" onClick={onClose}>
            {t('Done')}
          </Button>
        ) : (
          <Button size="sm" onClick={() => setStep({ kind: 'form' })}>
            {step.receipt.footer === 'retry' ? t('Try again') : t('Import again')}
          </Button>
        )}
      </div>
    ) : (
      <div className="flex justify-end gap-2 px-5 py-3">
        <Button
          variant="secondary"
          size="sm"
          disabled={importing && step.canceling}
          onClick={importing ? cancel : onClose}
        >
          {t('Cancel')}
        </Button>
        {!importing && (
          <Button size="sm" disabled={!target || chromeBlocked} onClick={() => void run()}>
            {confirmLabel}
          </Button>
        )}
      </div>
    )

  return (
    <Modal
      open
      onClose={importing ? () => {} : onClose}
      closeOnBackdrop={!importing}
      title={t('Import cookies')}
      description={t(
        'Cookies keep you signed in to sites. Cerin imports cookies only, never passwords.',
      )}
      width={480}
      footer={footer}
    >
      {step.kind === 'receipt' && (
        <div role="status" className="flex flex-col gap-2 px-5 py-4 text-[13px] text-main">
          {step.receipt.lines.map((line) => (
            <p key={line}>{line}</p>
          ))}
        </div>
      )}
      {importing && (
        <div role="status" aria-live="polite" className="flex flex-col gap-2 px-5 py-4 text-[13px]">
          <p className="text-main">
            {t('Importing cookies from {source}', { source: sourceName(source) })}
          </p>
          {step.canceling && (
            <p className={NOTE}>
              {t(
                'Cancel requested. If Cerin has already started adding cookies, it will finish and show what was added.',
              )}
            </p>
          )}
        </div>
      )}
      {step.kind === 'form' && (
        <div className="flex flex-col gap-4 px-5 py-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-secondary">{t('Import from')}</span>
            <AppSelect
              ariaLabel={t('Import from')}
              value={source}
              onValueChange={(value) => setSource(value as BrowserCookieSource)}
              options={[
                { value: 'chrome', label: t('Chrome') },
                { value: 'safari', label: t('Safari') },
                { value: 'file', label: t('A cookie file') },
              ]}
            />
            {source === 'chrome' && (
              <>
                <p className={NOTE}>
                  {t(
                    'Reads cookies from a Chrome profile on this Mac. Available only in the installed Cerin app on macOS.',
                  )}
                </p>
                {candidates && candidates.length > 1 && (
                  <div className="flex flex-col gap-1.5">
                    <span className="text-[12px] text-secondary">{t('Chrome profile')}</span>
                    <AppSelect
                      ariaLabel={t('Chrome profile')}
                      value={candidateId ?? ''}
                      onValueChange={setCandidateId}
                      options={candidates.map((c) => ({
                        value: c.id,
                        label: c.label,
                        description: c.available ? undefined : chromeProblem(c.reason),
                        disabled: !c.available,
                      }))}
                    />
                  </div>
                )}
                {chromeError !== null && <p className={NOTE}>{chromeProblem(chromeError)}</p>}
                {candidates?.length === 1 && candidate && !candidate.available && (
                  <p className={NOTE}>{chromeProblem(candidate.reason)}</p>
                )}
                <p className={NOTE}>
                  {t(
                    'macOS may ask for permission to read Chrome’s cookie encryption key. Cerin can import only if you allow it.',
                  )}
                </p>
              </>
            )}
            {source === 'safari' && (
              <p className={NOTE}>
                {t(
                  'Choose the Cookies.binarycookies file from Safari. Cerin reads only the file you pick.',
                )}
              </p>
            )}
            {source === 'file' && (
              <p className={NOTE}>
                {t(
                  'Choose a Netscape cookies.txt file, a Cerin cookie JSON file, or a Playwright storage-state JSON file. Only its cookies are imported.',
                )}
              </p>
            )}
            {source !== 'chrome' && (
              <p className={NOTE}>
                {t(
                  'Files can be up to 16 MB and hold up to 5,000 cookies. Partitioned cookies are not supported.',
                )}
              </p>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <span className="text-[12px] text-secondary">{t('Import into')}</span>
            <AppSelect
              ariaLabel={t('Import into')}
              value={destination}
              onValueChange={setDestination}
              options={active.map((p) => ({ value: p.id, label: profileName(p) }))}
            />
            <p className={NOTE}>
              {t(
                'Cookies are added to {profile} only. A cookie with the same name, site and path replaces the existing one.',
                { profile: targetName },
              )}
            </p>
          </div>
          <p className={NOTE}>
            {t(
              'Cerin copies cookies once, when you choose Import. They stay on this Mac, are not logged, and are not kept in sync with the source.',
            )}
          </p>
          {source !== 'chrome' && (
            <p className={NOTE}>
              {t(
                'Your original file stays where it is. Delete it when you are done, because it can sign in as you.',
              )}
            </p>
          )}
        </div>
      )}
    </Modal>
  )
}
