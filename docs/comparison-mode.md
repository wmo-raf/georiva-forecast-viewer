# Comparison mode

Two to four models drawing one quantity at one moment, so a forecaster sees
where they agree and where they do not. **Compare**, beside the model picker,
opens it wherever two models or more draw the quantity on the map; **Exit** goes
back to the first model at the same time. Desktop and tablet only.

Not in it: the Weather layer, overlays (wind, pressure, areas), difference maps,
two runs of one model, and observations.

## The frame

Controls are docked, never over a map: the quantity, the layout, one legend and
the toolbar along the top; each map under a strip with its model and run; one
time bar along the bottom, with a bar under the days for how far each model
reaches. Three layouts place the same maps:

- **Grid**, two by two. With three models the fourth space adds one.
- **Columns**, side by side.
- **Lead map**, the reference large and the others stacked beside it, zoomed out
  to show about the same area.

Two or three models open in columns and four in a grid, until the user picks;
the pick is remembered. The maps keep their view, time and marked place when the
layout changes, and all of them move together.

With three or more models, dragging a map by its strip onto another swaps the
two. The map itself is carried, and the one it is held over moves aside to show
the swap, which happens when it is let go; Esc, or letting go anywhere else, puts
both back. The menu does the same ("Change places"). The reference is
neither dragged nor dropped on: it is changed only by asking for it.

The first map is the **reference**. Pointing at any map marks the place on all
of them, each with its value and its difference from the reference. A strip's
menu changes its model or run, or makes it the reference.

## The rules (`web/src/state/compare.ts`)

**Time.** Models are matched by valid time. A time is offered when every model
whose run covers it holds that step, and at least two do. A model that has ended
says when, and the others go on. Playback waits for every map but one that failed.
It loads ahead as the single view does (`web/src/state/playback.ts`), and a step
counts as loaded once every map has it, so the slowest model sets the pace.
Stepping by hand loads the next few steps for every map too.

**Runs.** Each model opens on its own newest complete run.

**Totals since the run started.** Two totals can be compared only from one start
time. The operator marks such a quantity (*Total since run start*); every map
then uses the newest start they share, chosen once in the top bar. Where they
share none, each keeps its own run under a warning.

**Colours.** Every map uses the reference's colour table. A texture's codes stand
for values over its own stored range and curve, so the table is laid out again
for each (`recolour`): one value has one colour on every map. A model in another
unit is not drawn, and its map says so.

**Stored ranges.** A value beyond the range a variable is stored over was never
kept. A map whose model stops short of the scale says so ("Stored only up to
30 °C"); a value at that end reads "≥ 30.0" and has no difference.

**Gaps.** A model without the quantity keeps its place. A quantity that fewer
than two of the models have cannot be picked. A failed map has its own "Try
again".

## The address

`?source=gfs&quantity=t2m&time=…&compare=gfs,aifs@2026-12-28T18:00:00Z&layout=lead`

Models in order, each with a run only when one was picked, so a shared link opens
on the newest. `run` is the start picked for all of them. On a phone, or where
fewer than two of the models can be shown, the link opens `source` alone and the
notice says why.
