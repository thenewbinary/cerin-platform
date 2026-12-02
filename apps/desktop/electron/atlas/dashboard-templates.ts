import { call } from './client'

/** Creates a Custom Page from a template: the dashboard and its agent-reported panels. */
export async function dashboardsCreateSocialCommandCenter(
  teamId: string,
  input: unknown,
): Promise<unknown> {
  return call(
    'POST',
    `/teams/${encodeURIComponent(teamId)}/dashboards/templates/social-command-center`,
    input,
    { retry: false },
  )
}
