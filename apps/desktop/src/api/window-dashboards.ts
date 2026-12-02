import type {
  CerinDashboard,
  CerinDashboardDetail,
  CreateDashboardInput,
  CreateFromTemplateInput,
  CreatePanelInput,
  DashboardPanel,
  DashboardPanelAlert,
  DashboardPanelAlertInput,
  DashboardPanelSnapshot,
  DashboardViewRange,
  UpdateDashboardInput,
  UpdatePanelInput,
} from '../dashboards/schema'
import type {
  HomeActivityReading,
  HomeCalendarReading,
} from '../views/morning-paper/homeCalendarTypes'

export type WindowDashboardsApi = {
  dashboardsList(teamId: string): Promise<CerinDashboard[]>
  homeActivity(teamId: string, range: '7d' | '30d', timeZone: string): Promise<HomeActivityReading>
  homeCalendar(teamId: string): Promise<HomeCalendarReading>
  dashboardsFormerMembers(teamId: string): Promise<CerinDashboard[]>
  dashboardsCreate(teamId: string, input: CreateDashboardInput): Promise<CerinDashboard>
  dashboardsCreateSocialCommandCenter(
    teamId: string,
    input: CreateFromTemplateInput,
  ): Promise<{ dashboard: CerinDashboard; panels: DashboardPanel[] }>
  dashboardsGet(
    teamId: string,
    dashboardId: string,
    viewRange?: DashboardViewRange,
  ): Promise<CerinDashboardDetail>
  dashboardsUpdate(
    teamId: string,
    dashboardId: string,
    input: UpdateDashboardInput,
  ): Promise<CerinDashboard>
  dashboardsDelete(teamId: string, dashboardId: string): Promise<void>
  dashboardsRefresh(
    teamId: string,
    dashboardId: string,
    force?: boolean,
    viewRange?: DashboardViewRange,
  ): Promise<{ snapshots: DashboardPanelSnapshot[] }>
  dashboardsCreatePanel(
    teamId: string,
    dashboardId: string,
    input: CreatePanelInput,
  ): Promise<DashboardPanel>
  dashboardsUpdatePanel(
    teamId: string,
    dashboardId: string,
    panelId: string,
    input: UpdatePanelInput,
  ): Promise<DashboardPanel>
  dashboardsDeletePanel(teamId: string, dashboardId: string, panelId: string): Promise<void>
  dashboardsExecutePanel(
    teamId: string,
    dashboardId: string,
    panelId: string,
    force?: boolean,
    viewRange?: DashboardViewRange,
  ): Promise<DashboardPanelSnapshot>
  dashboardsGetAlert(
    teamId: string,
    dashboardId: string,
    panelId: string,
  ): Promise<{ alert: DashboardPanelAlert | null }>
  dashboardsSaveAlert(
    teamId: string,
    dashboardId: string,
    panelId: string,
    input: DashboardPanelAlertInput,
  ): Promise<DashboardPanelAlert>
  dashboardsDeleteAlert(
    teamId: string,
    dashboardId: string,
    panelId: string,
  ): Promise<{ ok: boolean }>
}
