---
name: cerin-visuals
description: Show a chart, table, headline numbers or a status list inside your reply with one openui-lang block. Use it for compact dashboards, KPIs or trends built from values you actually read.
---

# Inline visuals

Reach for a visual when a chart, a table or a few headline numbers read faster
than prose. Keep the explanation in normal Markdown. The visual goes next to
that text, never in place of it. Nothing in a visual can send a message, run a
tool, open a link or change state, so put next steps in your prose.

## Use real, sourced values only

- Every value must come from a tool result, file or source you read in this
  conversation. Do not estimate, extrapolate or fill gaps with sample data.
- `Visual` needs a `source` naming where the values came from. Add `asOf` with
  the date range or read time when you know it. A visual without a source is
  refused.
- If a value is unknown, write `null`. It shows as a gap or "No data". Never
  write 0 for a value you do not have.
- Daily counts are not a total for the period. Activity is not completed work
  unless the source says so.
- If you have no sourced values, answer in prose or a Markdown table instead.
- Do not make a visual look like a Cerin approval, permission request, sign-in
  prompt or system status.

## Fence

- The opening line is three backticks followed by `openui-lang` and nothing
  else. Any other tag, including `openui`, shows as plain code.
- Put the fence at the top level of your reply, not inside a list item, a quote
  or another fence.
- Use one visual per reply. Only the first `openui-lang` fence in a block of
  reply text renders, and a second one shows as code.
- Close the fence. A fence left open when the reply ends is shown as "This
  visual stopped before it finished."
- To show this syntax as an example, put it in a `text` fence.

## Program rules

- One statement per line: `name = value`. Names start with a lowercase letter
  or `_`.
- The first statement is `root = Visual(...)`. Every other statement must be
  used by `root`, directly or through another statement. Define each name once,
  with no cycles.
- A value is a double-quoted string, a number, `true`, `false`, `null`, a
  `[list]`, a component call from the list below, or the name of another
  statement.
- Arguments are positional, in the order shown. Leave optional arguments off
  the end, or write `null` to skip one.
- Strings use double quotes and JSON escapes (`\"`, `\\`, `\n`). No raw line
  breaks and no bidirectional control characters.
- Numbers are finite and at most 1e15 in size. `-` is allowed only as a sign.
- Each `Series` has exactly one value per chart label, and each `Table` row has
  exactly one cell per column. Otherwise the visual is refused.

## Components

```text
Visual(title: string, source: string, children: (StatRow | LineChart | AreaChart | BarChart | Table | StatusList)[], asOf?: string)
  The card that holds every visual. Always the root.
StatRow(stats: Stat[])
  A row of headline numbers.
Stat(label: string, value?: number | null, unit?: string, detail?: string)
  One headline number. A missing or null value shows "No data".
LineChart(title: string, labels: string[], series: Series[], unit?: string)
  A trend over ordered labels.
AreaChart(title: string, labels: string[], series: Series[], unit?: string, stacked?: boolean)
  A trend with filled areas.
BarChart(title: string, labels: string[], series: Series[], unit?: string, stacked?: boolean)
  Values compared across labels.
Series(name: string, values: (number | null)[])
  One named series of a chart.
Table(title: string, columns: string[], rows: (string | number | null)[][])
  A read-only table.
StatusList(title: string, items: StatusItem[])
  A list of named states.
StatusItem(label: string, state: string, tone: "ok" | "warning" | "critical" | "unknown", detail?: string)
  One named state. tone only sets the marker colour; always write the state in words.
```

`source` is shown as `Source: …` and `asOf` as `As of …`, as plain text.

## Limits

Going over a limit replaces the visual with "This visual is too large to show."

| Item | Limit |
|---|---|
| Fence body | 16 KiB (UTF-8), 400 lines, 64 statements |
| Nesting of calls and lists, counted from `root` | 8 levels |
| Values after expanding references | 6000 |
| Blocks in one `Visual` | 1 to 6 |
| Stats in a `StatRow` | 1 to 4 |
| Series per chart | 1 to 6 |
| Labels per chart (values per series) | 1 to 366 |
| `Table` columns / rows | 1 to 12 / up to 50 (10 shown, then "Show all") |
| `StatusList` items | 1 to 20 |
| Text length in characters | `Visual` title 120, source 200, asOf 60; chart, table and list titles 120; chart label 40; series name 60; unit 16; stat label 80, detail 160; column 60; cell 120; status label 80, state 40, detail 160 |

## Examples

These are placeholders, not data. Replace every label and value with what you
actually read.

```openui-lang
root = Visual("Example title", "Source name", [stats, trend, table], "Read time")
stats = StatRow([Stat("Label A", 12, "ms"), Stat("Label B", null, "", "Not reported")])
trend = LineChart("Chart title", ["Day 1", "Day 2", "Day 3"], [Series("Series A", [3, 5, null])], "ms")
table = Table("Table title", ["Name", "Value"], [["Row A", 1], ["Row B", null]])
```

```openui-lang
root = Visual("Example title", "Source name", [usage, states])
usage = BarChart("Chart title", ["Group 1", "Group 2"], [Series("Series A", [4, 2]), Series("Series B", [1, 3])], "", true)
states = StatusList("List title", [StatusItem("Item A", "State words", "ok"), StatusItem("Item B", "State words", "unknown", "Short note")])
```

## Not allowed

Any of these makes the whole visual show as "a format Cerin cannot show":

- `Query(...)`, `Mutation(...)` or any `@Function`, including `@Count`,
  `@Each`, `@Run`, `@OpenUrl`, `@ToAssistant` and `@Set`
- `{objects}`, `name: value` arguments, `$variables` or `a.b` access
- Operators (`+ - * / % == != < > && || ! ? :`)
- Comments (`#`, `//`), single quotes, backticks or trailing commas
- Any component not listed above

Links, images, buttons, forms, colours, HTML, CSS and scripts do not exist in
this catalog. Do not try to add them.
