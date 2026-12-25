# Develo

Develo is a web app for tracking changes in cycling fitness, using power and heart rate from everyday rides. Fitness progress tracks several parts of fitness over time, from a 5-second sprint to power late in a long ride.

Rides differ so much from day to day that it's hard to see progress by looking at them one at a time. In Develo, steady riding from recent weeks is compared with earlier steady riding at the same heart rate. The result is better, about the same, or slipping when there is a clear answer. Otherwise it is "Not enough rides yet" when there is too little to compare, or "Too close to call" when the change could still be chance. A change that is too close to call comes with its size or its likely range, and with the change that a clear answer needs. Every ride in the comparison is listed below the answer, along with the rides that were left out and the reason for each.

Now opens with today’s ride. Select any of the next six days to preview it. Adjust ride lets you shorten the session, choose another workout that fits, and review changes before saving. The Zwift file uses the same steps shown on the chart. After a ride, Now shows what you recorded. You can rate a recent workout and compare it with an earlier one in the same setting.

The other pages cover every ride and race with its own page (Rides and races), repeated interval workouts (Workouts), and climbs indoors and outdoors (Climbs). The weekly plan (Plan) suggests the next seven days from a usual week, races, and recent rides. Targets change with how the last workouts went, and tired days, easier weeks, and main races change the plan. FTP, colors, and saved data are under Settings.

Open a recording in **Rides and races** to replay its charts. Drag the slider to move through the ride. Select an effort once to highlight it on the full timeline and again to zoom in. Escape or **Whole ride** restores the original view. Interval rows use the recorded efforts. Other rides show quarters based on five-second power readings. Choose an earlier ride or, with three or more matches, the median. Develo uses up to 12 rides in the previous year, keeping indoor and outdoor rides separate and matching ride type, duration within 25%, and interval format where available.

On rides of at least 30 minutes, **Endurance** shows time below, within and above your chosen watts. Races, commutes and recognized interval sessions open directly to pacing. The default range runs from 55% to under 75% of the FTP before that ride. Editing the range affects only the open review. Time in range uses complete 30-second averages. The longest uninterrupted stretch ends at a gap or an out-of-range reading. To compare heart rate earlier and later in one ride, Develo skips the first ten minutes and matches steady three-minute stretches within 5 W. At least two pairs are required. Older local files may only have power for this comparison.

**Your week** on a recent ride compares the current plan with a second calculation that leaves out that recording. The dates shown belong to both plans. Riders can rate a matched workout for up to 28 days and change their answer. If the same workout has repeatedly gone better with more recovery between hard days, an automatic recommendation can switch to a shorter session or an easy ride. The comparison uses recorded hard days, the same setting and the same pacing mode. These rules describe the rider’s history and do not establish the cause of a power change.

Open **Fitness profile** from **Fitness progress** or **Best power** on Now. Choose six or twelve weeks and an indoor or outdoor history. The profile starts with the setting with more recent days of recorded power. It excludes commutes and uses up to 365 days on the current meter, including the selected weeks. The blue points show recent bests and the gold diamonds show bests over the whole comparison window. A gap in the curve means there is no usable effort for that duration.

**Current estimates** uses the last 42 calendar days even when you select a twelve-week chart. For local rides the window ends on the device’s current date, so an old file cannot keep a result current indefinitely. Reimport to include new rides. Open an estimate to see its source and assumptions. The profile never writes to the planner, threshold settings or saved power tests.

- **FTP** uses the most recent dated rolling FTP from Intervals.icu across riding settings if it falls in the window. The number in Settings still controls training. Develo also shows a [20-minute estimate](https://pubmed.ncbi.nlm.nih.gov/31952081/) when the setting’s recent best is within 5% of its reference best. It takes 95% of the recorded average and serves as a fallback when no current rolling FTP is available. The test starts with a 45-minute warm-up that includes a hard 5 minutes, and an ordinary ride does not. A [review](https://doi.org/10.1007/s00421-021-04833-y) reports that 95% of 20-minute power is higher than the power held for an hour, and its authors advise against estimating FTP from a single effort.
- **Critical power and W′** use a [two-parameter fit](https://doi.org/10.1007/s00421-021-04833-y) to [3, 7 and 12 minutes](https://pubmed.ncbi.nlm.nih.gov/24022574/). Develo scans five-second averages for each duration. It requires three different dates in the same setting and meter history, each within 5% of the corresponding best over up to a year. It chooses the combination with the highest sum of fractions of those bests, then fits power in watts against 1,000 divided by duration in seconds. The intercept is CP in watts and the slope is W′ in kJ. Power must fall with duration, each effort must exceed positive CP, and each fitted power must be within 5% of the observation. These selection and fit checks are product choices. Ordinary ride efforts may be submaximal. In the study of 14 cyclists behind these durations, critical power was nearly the same in field and laboratory tests. W′ was 42% higher in the field and agreed poorly, so treat it as a rough number. The ranges show sensitivity to leaving out one day at a time and have no statistical coverage guarantee.
- **[Compound score](https://www.jsc-journal.com/index.php/JSC/article/view/733)** multiplies five-minute watts by watts per kilogram, using the unrounded recent best and the rider mass saved with that effort. It is expressed in W²/kg. If mass is missing you can enter it for a temporary preview. The importer keeps the recorded activity weight in the private ride file.

Select a duration from five seconds to an hour. The counts show distinct recent days within 5% of the corresponding best. The profile highlights a strength with at least two such days and a duration with no recent effort that close. Both need three recorded days including one before the selected weeks. A lower peak can reflect fewer opportunities to ride hard. The training goal selects an initial duration. These descriptions leave the plan and targets unchanged. Select a ride to highlight the effort in **Ride review**, then select the effort again to zoom.

**Endurance efficiency** uses the median power on steady stretches at a fixed heart rate, with one reading per ride and at least three dates per period. **Durability** lets you vary the prior work in 250 kJ steps. It compares the strongest five minutes after that much work with the strongest five minutes anywhere on the same ride. Both use five-second averages, including zeros. The suggested workload is near 4 kJ per watt of FTP, preferring levels with three or more dates. Different workloads can select different rides. The training block comparison still uses elapsed time for durability.

In **Fitness progress**, compare two six-week or twelve-week blocks, or compare six weeks with the same period 52 weeks earlier. Blue marks the recent block and orange marks the earlier one. Both include all rides by default. The same indoor or outdoor filter applies to both. Select a duration to open the source rides. The dashboard also compares steady power, interval repeatability, climbing and late effort. For rides of at least an hour, durability compares the best five minutes after minute 45 with the best five minutes anywhere in that ride. Pacing affects this ratio. Test history keeps the separate comparison based on work in kilojoules.

**Endurance and efficiency** shows weekly power near a fixed heart rate, time in range and the typical longest stretch. Select a week to see its rides. The weekly power chart uses one median per ride. When those readings span a change of power meter, the chart flags the change and shows the raw readings. The separate **Heart rate by power** slider moves a 10 W window in 1 W steps. Both periods use the same absolute wattage. Each pair compares one recent day with one earlier day within 3 W, both indoors or both outdoors. If a meter changed indoors, the change rules out indoor pairs that span that date. Outdoor pairs remain eligible. A change with no location applies to both. Temperature matching optionally limits the gap to 5°C (9°F). The suggestion uses the number of matches, capped at six, with ties going to the center. Bands with fewer than three pairs have no estimate. When no band qualifies, Develo explains the gap and omits the suggestion. These cutoffs are product choices. Nearby bands share rides. The existing adjusted trend has its own uncertainty estimates and time periods.

The plan starts from a usual week, taken from the first weeks of rides. It stays the same when rides are missed, and a different one is only offered. Riders with few rides are asked whether they already do interval workouts, and ride easy until they answer. A planned workout is looked for in the recording. When it can't be found, a question on Now and Plan asks whether it was done. After a long break, being sick, or a main race, the plan has a few easier days, which can be skipped. Without power, workouts go by effort and show no watts.

On Plan, choose a training goal or keep the usual rotation. With a specific goal and **Let Develo choose**, the plan favors workouts you’ve finished consistently. Open **Recent attempts** in the workout details to see the rides behind the recommendation. The [workout library](docs/workout-selection.md) has 20 formats. Open a day to set the available time, explore each interval by hovering or tapping, and download a Zwift workout.

Drag a ride to another day, choose **Move a ride**, or press M on a ride in the calendar. Check the updated week before saving. **Add event** lets you enter a race or target a climb. A priority event shortens training before it. Choosing a new training goal in this dialog changes your preferences until you change them again. **Download calendar** saves a local iCalendar snapshot of the week’s rides and upcoming events. Edits update Now and Plan in the current browser. They do not sync to Intervals.icu. Later edits require a new download.

**Training replay** opens from Now, Plan or a past ride. Select a date to compare that morning’s recommendation with the recorded ride. The weekly view counts hard days in Monday’s plan, in the recommendations made each morning and in the recordings. It explains when an interval day changed to an easy ride or rest. The Monday to Sunday limit can differ from the rolling seven-day limit. Turn off **Show recordings** to hide recordings and recommendations after the selected morning. Each morning uses only earlier local ride dates. The planner infers a usual week and takes the last available FTP from those recordings. Replay assumes regular interval experience and excludes sprints. Its goal is independent of your live settings. It has no record of your previous calendar, time constraints, upcoming races or fatigue reports.

A detected workout can match the format but have fewer repetitions. Power comparisons require a single recognized session, the expected repetitions, no race and no missing stream that day. When the ride differs from the plan or the suggestion was by feel, a separate estimate shows what a fixed target for the recorded format would have been. These estimates are calculated before Develo looks up the recording.

The replay also shows the steady power assessment available that morning. A separate follow-up compares the 42 days before that morning with the 42 days starting that day. It keeps the original heart rate and uses the median of daily median watts within 3 bpm on endurance rides. Each period needs at least three eligible dates. A recorded power meter change within the comparison prevents a result. This describes the training that actually happened. It cannot establish whether following the replayed plan would have improved fitness.

On a climb, **Climb history** compares elapsed time, average power or pacing over two periods. Select an attempt to replay it, or choose **Plan for this climb** to set a date.

On Climbs, pick two attempts to replay them together. The markers and power lines share one clock. Drag across the power chart to replay a surge or a recovery. The chart uses five-second averages when they match the climb clock and the timed climb samples otherwise. **Compare rides** shows both attempts at the same distance. The replay follows the recorded road. Surrounding terrain is illustrative and can be switched off. The view shows how much it exaggerates elevation.

Select a bar under **Time gained and lost** to compare the same stretch of both attempts. The table shows the gradient, split times, time-weighted power and heart rate, and power for each half of the distance. **Replay section** starts both clocks at zero on that stretch. Use the arrows to move between sections or **Whole climb** to return. Single rides show elapsed time for each section.

**Key moments** shows the highest average power for each duration on each recorded climb. Choose a value to pause at the start of the effort and highlight it on the shared clock. Choose it again or use **Replay effort** to play to its end. The other rider stays on the same elapsed clock. The calculation uses continuous five-second averages with both edges inside the climb, including zero watts. It skips intervals with missing readings and rides where riding time and elapsed time don’t align. It excludes virtual rides and section replays.

**Try pacing** pairs one recording with a virtual ride. It starts from the highlighted effort’s ride, or the first usable ride in the comparison. Choose **Target time** and enter minutes and seconds or hours, minutes and seconds to estimate the average power required. The slider stays within the changes the model can estimate for this recording. Select a section below the power timeline to see where the virtual ride gains or loses time. Try changing power throughout the climb, easing off for the first quarter, or pushing harder on steep parts. The last two options keep mechanical work in kilojoules constant. **Beat my best** estimates the power change needed to finish a second ahead of the faster of the displayed best and its rounded replay time. These can differ because the replay measures elapsed time between samples. The simulation stays on the open page and never changes the ride history or personal bests.

The model matches each stretch to the recorded speed and power. It uses averaged power samples scaled to the recorded average. The calculation assumes an 85 kg rider and bike, a rolling resistance coefficient of 0.005 and an air resistance force of 0.2 times speed squared in SI units. Speeds from comparable attempts on the same road can contribute up to 20% to the speed estimate used for drag. The replay omits virtual heart rate. The model cannot predict fatigue, changing winds or drafting. Its checks use synthetic rides. Small differences in estimated times may have little practical meaning.

A comparison link identifies the two attempts. It works wherever the same rides are available. Develo keeps up to 32 recent comparisons per rider in this browser, including position, view and replay speed. The settings file includes ride IDs and can include the start and end coordinates of named climbs.

The page of each ride has a checkbox that marks it as a race, because ride files do not say so. The plan counts every race as a hard day.

Settings has the FTP, which is the highest power a rider can hold for about an hour, the date of a new power meter, light or dark colors, the names given to climbs, and the units. Distances, heights, speeds, and temperatures are shown in miles, feet, and °F, or in kilometers, meters, and °C. The first choice comes from the language of the browser.

A first visit opens an introduction with three made-up riders to choose from. Their rides end the day before the visit, so the plan always starts today. The rides are worked out in the browser, by background workers when the browser has them (`src/ui/demo-worker.ts`). The two pictures on the introduction come from saved numbers in `src/ui/welcome.json`. An intervals.icu account can be connected from there or from **Your rides**. Develo asks for permission to read activities and downloads the rides to the browser.

**Your rides** is the page for your own recordings. Open FIT, TCX and GPX files, a folder, or a zip file such as a data export, or drop them on the page. The files are read in the browser, and the rides are kept there for the next visit. A file that was opened before is skipped, and recordings under 5 minutes and other sports are left out. A ride that is there both as a file and from intervals.icu counts once, and race marks and workout ratings stay with it. After a change to the calculations, rides from intervals.icu are worked out again by themselves, and rides from files need their files opened again. Files do not hold an FTP, so the page asks for it and suggests 95% of the best 20 minutes in the last year. When the FTP changes in Settings, workouts and hard days in rides from files are worked out again. Those in rides from intervals.icu keep the FTP saved with each activity.

Nothing is shared between devices. A rider who connects intervals.icu on a phone and on a computer downloads the same rides on each. Plan choices, answers about workouts, race marks, climb names, and other settings stay in the browser where they were entered, and the settings file can copy them to another device.

## Setup

Node 22.18 or later is required.

```
npm install
npm run dev
```

The second command prints a local address for the demo. To run the tests, use `npm test`. To build the finished page in `dist/`, use `npm run build`. Run `npm run welcome` after a change to the made-up riders or to the calculations, and about once a year, to save the numbers for the introduction again. A test fails when they no longer match the rides. Each push to the main branch runs the tests, builds the page, and publishes it once the repository is public.

To run the calculations on ride files saved from the intervals.icu API, use `npm run local -- <activities.json> <folder of streams>` and then `npm run dev`. To include a meter change, add its date and location after the streams folder, for example `2025-04-15 indoor`. Choose `indoor`, `outdoor` or `all`. You can change these details in Settings. The results are kept in `local/`, which is ignored by git and left out of the built page. The development page shows them until you add rides under **Your rides**. Rides kept in the browser come first, and the ones in `local/` return when nothing is kept.

**Workout history** includes rides you explicitly tagged `intervals` on Intervals.icu and rides with repeated efforts identified from power. Races and commutes stay separate. Tags are read at import, so a later edit appears after another import. The app keeps a short workout label and leaves unrelated tags out of the summary. A tag alone excludes the ride from endurance comparisons and readiness checks. It makes the day a hard day, unless the tag is sweet spot or the power shows less than two minutes above FTP. It cannot supply watts or advance a target. Power comparisons use measured repeats. Only a match to a library format can inform its target.

Intervals.icu can link a ride to the workout planned for that day, and then gives the ride the workout's name and tags. When a linked ride names a format such as 30/15 or 4 x 8 and the recording does not show it, Develo uses neither the name nor the tag, and the ride page says so. Names without a format, sprints, and sweet spot cannot be checked this way and stay as they are. The rules are in `src/calc/planned.ts`.

Run `npm run recognition` after a local import to compare detection with tagged rides, split by recording location. This covers rides with a local file after duplicate removal. An untagged ride has unknown workout status. The counts describe this archive. Tagging may be selective and the detector may recognize only part of a workout.

Run `npm run replay` after the local import for aggregate counts of planned and recorded days. Use `npm run replay -- YYYY-MM-DD YYYY-MM-DD` for an inclusive range of completed days. Add `--verify` after the argument separator to compare each plan against a copy of the archive truncated before that morning. This also checks the fitness assessment every 40 days and on each detected interval day. The check covers the exported summaries. Source records edited later can still reflect later corrections. Rebuild older local imports to include missing file dates and rolling threshold estimates.

## Method

The comparison is based on power at a fixed heart rate. A rider who makes 160 W at 130 bpm, and made 140 W at 130 bpm a few months ago, has probably gotten fitter.

1. Steady 3-minute stretches are found in each ride, skipping the first 10 minutes.
2. Power at one heart rate is estimated from all the steady stretches in a week. That heart rate is picked once for each rider, from the middle of their steady riding. The estimate is adjusted for temperature and for riding indoors once there are enough rides to measure both effects.
3. Every four weeks, the average of the latest 8 weeks is compared with the average of an earlier 39 weeks. There is an 8-week gap between the two periods.
4. Riders with enough rides from two years ago get a second comparison, between the latest 8 weeks and the 26 weeks centered two years earlier.
5. The answer is "better" or "slipping" only if the change is more than 3.5 times its standard error (4 times for the two-year comparison), which is a measure of how much the difference would vary by chance.

Interval workouts are found from power alone, as a set of efforts with similar length, power, and rests. In 30/15 workouts, a late or weaker repeat stays in its set and counts at the power it was ridden at. Indoor climbs are matched by length, height, and shape. Climbs with GPS positions, indoors or outdoors, are matched by where they start and end.

The rules for the weekly plan, the evidence behind each one, and the results of testing them on simulated riders are in [docs/adaptive-intervals.md](docs/adaptive-intervals.md).

## Accuracy

The method was tested on simulated riders whose fitness never changed, by counting how many were told "better" or "slipping" at some point in a year. The result was 1.8% of new riders, and 3.2% of riders with enough history for both comparisons. In the worst case tested, where half of the week-to-week variation came from good or bad spells lasting weeks, it was 17%.

## Limitations

- The cutoffs were set using the week-to-week variation of a single rider, which was about 2 bpm. They are scaled to each rider's own power and heart rate, but that has not been tested on anyone else.
- The effect of the choice of heart rate on the accuracy numbers above has not been tested.
- New riders need at least 21 weeks of rides before they can get a first answer. The page gives the earliest date for it. Climbs, workouts, and best power work from the first rides.
- Switching to a different power meter can look like a change in fitness. The date of a new meter can be entered in Settings, but the jump in power itself is not corrected.
- There is no tested rule yet for whether a change in a repeated workout or climb is large enough to matter.
- The steady stretches can include hard riding, such as parts of a 30/15 workout.
- The plan's rules were tested on simulated riders only. That can show whether targets are too high or too low, but not whether the plan improves fitness.
- Heart rate can also be lower when a rider is tired. There is no way to separate that from fitness using these rides alone.

## Code

The calculations are in `src/calc/`, separate from the page itself in `src/ui/`. Ride files are read in `src/files/`, rides are kept by `src/store/`, and intervals.icu is reached through `src/connect/`. The page brings these together in `src/ui/own.ts`. The made-up riders are in `src/demo.ts`, and the wording of the answers is in `src/words.ts`. Every distance, height, speed, and temperature is converted and written in `src/ui/format.ts`, and stored numbers never change with the units. A test fails when a unit is written by hand in any other file of the interface.

The calculations were first written in R, and the two versions are compared on made-up rides as part of the tests. The R results are saved in `test/fixtures/`. The scripts in `check/` make them again: `make_fixtures.R` for the progress comparison, workouts, and climbs, `make_plan_fixtures.R` for the weekly plan, and `make_profile_fixtures.R` for the fitness profile. They require the original R code, which is not in this repository.

## Privacy

Develo runs entirely in the browser, and rides and settings are kept there. There are no analytics, and the built page is set to block anything from other websites, apart from requests to intervals.icu. All of the rides in this repository are made up. The [privacy page](privacy.html) covers what is kept in the browser and what is read from intervals.icu.

## License

MIT
