# How Develo chooses a workout

On **Plan**, choose a training goal. The usual rotation stays in place until you change it. **Training preferences** lets you choose which rides inform power targets, enter test results, or leave out individual workouts. **Workout library** previews all 27 formats without changing the plan. Use **Compare with** to see two profiles on the same power scale. Each chart spans the duration of its own ride. Open a day to change just that workout or reduce the time available.

## Goals and workouts

| Goal | Formats |
| --- | --- |
| Aerobic power (VO₂max) | 4 × 8, 5 × 5, 4 × 4, 30/15s, 4 × 3 with hard starts or even pacing, 6 × 5 with surges, one to three sets of decreasing intervals |
| Sustained climbs | 3 × 12, 3 × 15, 4 × 12, 2 × 10, 3 × 10, and sweet spot workouts of 2 × 15, 2 × 20, 2 × 25 and 3 × 20 |
| Repeated surges | 30/15s, 8 × 1, 6 × 5 with surges or even pacing, decreasing intervals |
| Sprint finish | Three sets of four seated 6-second sprints, or four 10-second sprints with 2 or 4 minutes of recovery |
| Sprint intervals (SIT) | Four 30-second sprints, three 20-second sprints, or three sets of three 30-second sprints during a longer ride |
| Longer easy rides | Easy riding within the planned hours. Scheduled races remain on the calendar. |

A hard start changes how the rider paces an interval. In the 3-minute version the rider starts hard for a minute and backs off for two. The even version has the same average power and recovery. A rider who switches from repeated surges to VO₂max keeps the same history for 30/15s.

## Longer intervals

Under **Longer intervals** in Plan settings, choose whether the steady workouts build up as a threshold progression (the default) or a sweet spot progression, or stay the same. The page shows every step, the present one, and why it is planned. The [rules](adaptive-intervals.md#workouts-that-build-up-practice) are common coaching practice.

## How a day gets its workout

1. The [weekly plan](adaptive-intervals.md) sets the hard days, accounting for completed rides, races, illness, fatigue and easier weeks. The shortest eligible workout sets the minimum time. Choosing a different workout cannot turn a rest day into a hard day.
2. The goal and exclusions determine the options. Riders new to intervals start with easy rides. A regular interval rider can select either sprint goal. The plan requires a previous full session for the longer ride with nine sprints. For 4 × 12 minutes it requires one too, or two sessions of 3 × 12 in a row held to the end, and then suggests it as the next step. The latter also requires racing experience.
3. Each option must fit the time left in the day and week. It includes 15 minutes to warm up, all recoveries and 5 minutes to cool down. Spare time goes to easy riding. For example, 3 × 15 minutes takes 73 minutes. A rider with an hour can do 3 × 12. With 45 minutes, 2 × 10 fits. Before a main race only appropriate shortened versions are eligible.
4. A choice for that date takes priority, followed by a moved workout that still fits. If the usual or preferred session proved too hard in the last week, the plan looks for a related workout with less time at hard effort. When none fits it leaves the day easy. A sprint's high effort rating alone does not count as failure.
5. The plan honors a preferred workout that fits. The usual rotation keeps its order when the scheduled workout fits. With a specific goal and **Let Develo choose**, the plan considers how recent workouts went. It can switch to a shorter format for a second hard day.

## How recent rides affect the choice

For example, a rider with a VO₂max goal finished two hard-start workouts and one more recent 30/15 workout. Power on the first and last intervals was close each time. If both workouts fit, the plan favors hard starts. A second hard day can use 30/15s. Setting a preferred workout or picking one for a specific day takes priority.

**Recent attempts** shows up to three rides from the past 12 weeks. Open **Details** on Now, select a day on Plan, or compare workouts in the library. Each date opens the recording. The list includes attempts at the full workout, even when the rider stopped early. It leaves out shortened plans, days marked too tired and rides the rider marked as interrupted. Develo can miss a session when a recording ends too early to identify the workout.

The most recent attempt must be within six weeks of the planned day to influence the choice. Develo counts consecutive completions back from that attempt.

- Power in the final set or interval must be within 4% of the first. For workouts with an adjustable power target, average power across the efforts must reach at least 98% of the saved target. Decreasing intervals have different effort lengths, so the plan skips the first-to-last comparison. Riders may stop this workout early. With at least four efforts it still counts as a hard day, and stopping early or a high effort rating never leads to an easier workout next time. Only a full workout counts as a completion.
- A rating above 7 out of 10 breaks the run of qualifying attempts. A missing rating stays unknown. Sprints use completion alone because high effort and a drop in power are common. An explicit report that the ride was too hard always counts.
- Among qualifying workouts, Develo first favors a format the rider has yet to do or plan in the preceding six days. Then it favors more consecutive completions, more of those rides with a rating and finally the most recent one. The choice never compares raw watts across formats. A shorter second session, recovery rules and a taper can take precedence.

Turn off **Use my recent workouts to choose intervals** under **Training preferences** to follow the goal’s default order. The schedule, recovery checks, experience requirements and power targets still use ride history. Ratings and interruptions follow the existing 28-day retention period. Develo recalculates the comparison locally and saves no separate scores.

These rules describe which workouts a rider has been able to repeat. They cannot establish how much a particular workout changed fitness. The time windows and cutoffs are coaching judgments. No trial has tested this ranking.

## Power and feedback

- Workouts with a steady target start from a share of FTP and follow the [target rules](adaptive-intervals.md). A workout cut short for another reason, such as running out of time, keeps its target. On a workout by feel, a fatigue warning prevents a higher target. A maximum effort rating does not, because riding by feel asks for it.
- With critical power and W′, the 3-minute efforts use 60% of W′ over 180 seconds. A hard start uses half of that amount in the first minute. For example, 240 W and 18 kJ yield 330 W followed by 285 W, averaging 300 W. The decreasing efforts use the same 5-minute power estimate with easier periods below critical power.
- With maximal aerobic power, the 6 × 5 efforts use 100% during surges and 77% between them, or 84% for even pacing. Without the relevant test results the chart uses an FTP estimate. Develo does not automatically raise variable power targets based on a single average.
- Sprints are by feel. An available best for the same duration in the past year gives context. Without one, the chart shows timing alone. The Zwift file leaves power open during each sprint and gives a cue 10 seconds ahead.
- The chart and Zwift file use the same sequence of seconds. Hover or tap a step, or focus the chart and use the arrow keys. Zoom in to read short efforts.

The planner first looks for the workout it asked for on that day, and allows uneven power and a missed target. Other rides are matched using power, timing, recovery and pacing. Races, future rides, ambiguous dates, and recordings that differ from the saved format stay out of automatic target updates. The indoor or outdoor filter applies to workout choices and power history. The calendar still counts hard rides in either setting. The browser keeps scheduled targets and interval counts for a year to match rides, and rider answers for 28 days. Earlier summaries may lack sprint records. They need to be regenerated from the streams to include them.

## Evidence and limits

Each workout links to its study under **Study details**. The [library](../src/calc/library.ts) records the workout structure and source together. Several studies used different progressions, warm-ups or recovery times. The app estimates the watts for an individual rider.

- [Seiler and colleagues](https://pubmed.ncbi.nlm.nih.gov/21812820/) compared 4-, 8- and 16-minute efforts. Riders paced themselves. The trial does not establish an FTP percentage for every cyclist.
- [Rønnestad and colleagues](https://onlinelibrary.wiley.com/doi/10.1111/sms.13627) compared 30/15s and longer intervals in elite cyclists. The groups had similar changes in maximal oxygen uptake. The short-interval group improved more in 20-minute power.
- [Miller and colleagues](https://pmc.ncbi.nlm.nih.gov/articles/PMC10747366/) compared hard starts and even pacing. [Bossi and colleagues](https://pubmed.ncbi.nlm.nih.gov/32244222/) compared surges and even pacing. Both measured responses during exercise. Neither comparison establishes which pacing pattern gives better long-term results.
- [Hazell and colleagues](https://pubmed.ncbi.nlm.nih.gov/20424855/) studied 30-second sprints with 4-minute recoveries and 10-second sprints with 2- or 4-minute recoveries. [Gillen and colleagues](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0154075) studied 20-second sprints in previously inactive men. Results depend on the population and training program.

The original planning simulation covered three workouts. Automated tests for the expanded library check timing, recognition on synthetic recordings, selection and export. Real rides can include pauses, missed efforts and noisy power readings. A shortened or ambiguous recording can go unmatched. The page then asks whether the workout was done. Performance benefits from these recommendations remain untested.
