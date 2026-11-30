import { createLibrary, createStreamingParser, defineComponent } from '@openuidev/react-lang'

import { OPENUI_ROOT } from './openuiCatalog.ts'
import { openUIReadTheSame } from './openuiCrossCheck.ts'
import { defineVisualComponents } from './openuiSchema.ts'
import {
  SeriesView,
  StatRowView,
  StatView,
  StatusItemView,
  StatusListView,
  VisualCardView,
} from './VisualCard.tsx'
import { AreaChartView, BarChartView, LineChartView } from './VisualChart.tsx'
import { TableView } from './VisualTable.tsx'

import type { VisualElement } from './openuiGate.ts'
import type { ComponentRenderer, DefinedComponent } from '@openuidev/react-lang'

const VISUAL_RENDERERS: Record<string, ComponentRenderer> = {
  Visual: VisualCardView,
  StatRow: StatRowView,
  Stat: StatView,
  LineChart: LineChartView,
  AreaChart: AreaChartView,
  BarChart: BarChartView,
  Series: SeriesView,
  Table: TableView,
  StatusList: StatusListView,
  StatusItem: StatusItemView,
}

/** The fixed catalog as an OpenUI library: no functions, no actions. */
export const visualLibrary = createLibrary({
  components: defineVisualComponents<ComponentRenderer, DefinedComponent>(
    defineComponent as (config: {
      name: string
      props: DefinedComponent['props']
      description: string
      component: ComponentRenderer
    }) => DefinedComponent,
    (name) => VISUAL_RENDERERS[name],
  ),
  root: OPENUI_ROOT,
})

const schema = visualLibrary.toJSONSchema()

/** Parses an admitted body the way Renderer will (a completed stream) and compares the result. */
export function openUIAgrees(body: string, admitted: { tree: VisualElement; statements: number }) {
  try {
    return openUIReadTheSame(createStreamingParser(schema, OPENUI_ROOT).set(body, true), admitted)
  } catch {
    return false
  }
}
