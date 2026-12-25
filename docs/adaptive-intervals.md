# Adaptive interval rules

The weekly plan can change with a rider's recovery, their last workouts, and their race calendar. The rules are in `src/calc/adapt.ts`. They are meant to keep the plan close to what the rider can do now. They do not find a "best" workout for a rider, and there is no evidence that they make a rider fitter than a good fixed plan.

The simulation below covers the original rotation of 30/15s, 4 × 8 and 3 × 15 minutes. See [How Develo chooses a workout](workout-selection.md) for the current library, power estimates, and changes to the rules for interrupted efforts and maximum effort ratings.

## Evidence labels

- **Tested in trials:** the rule, or most of it, was used in a trial with people.
- **Reasoned:** trials point this way, but the rule itself was not tested.
- **Practice:** a common habit or a judgment, with no test behind it.

The papers were checked against their published records, and the full text of each one was read. Supplements were not read. Papers for which only the abstract was available are not used.

## Rules

### Recovery check (tested in one trial, with changes)

The check comes before a hard workout and uses up to three signals.

| Signal | Off when | Needed |
|---|---|---|
| Feel | Fatigue or leg soreness is 6 or 7 on a scale from 1 to 7 (4 is normal), or the two add to 10 or more | Both answers that day, or one answer of 6 or 7 |
| Heart rate on easy rides | 4 bpm or more above the two weeks before, at the same power and in the same setting (indoors or outdoors) | One steady easy ride in the last 3 days and two in the 14 days before those |
| Heart rate variability (HRV) | The average of 7 days is outside the 28-day average plus or minus half a standard deviation | 4 readings in 7 days and 14 in 28 days |

| Signals available | None off | One off | Two or three off |
|---|---|---|---|
| Two or three | Normal | Hold | Easy |
| Feel only | Normal | Easy | |
| Heart rate only, or HRV only | Normal | Hold | |
| None | The usual plan applies | | |

- **Normal:** the workout stays.
- **Hold:** the workout stays, the target does not go up, and no extra hard day is added.
- **Easy:** the workout becomes an easy ride and moves to a later day if the other rules allow. Easy hours fall by 25 percent for three days. The rider can still choose "Ride it anyway."

The limits for the answers, the heart rate and the HRV range, and the counting of signals, come from a trial with 30 recreational runners. Their 10 km times improved more than with a fixed plan (6.2 against 2.9 percent), and their top treadmill speed did not differ clearly (4.0 against 3.0 percent) [1]. The trial averaged HRV over the last 3 nights, checked twice a week, and raised training when all signals were normal. The 7-day average, the check before each hard workout, and leaving a normal workout unchanged are choices made here. No repeat of the trial and no trial of these limits in cyclists was found. Pooled trials of HRV alone show a small benefit at most, and the interval for performance includes zero [2]. How a rider feels follows training load at least as well as most measurements [3]. What to do when signals are missing is reasoned.

Easy rides are compared with these limits, which are judgments: power up to 85 percent of FTP, early in the ride, at least five steady stretches of 3 minutes, average power within 10 percent of FTP of each other, and outdoor rides no more than 9°F hotter than before.

### "Too tired" (reasoned, not tested in trials)

- A press decides that day. No second signal is needed, and the choice is not questioned.
- For the next 3 days, the feel signal counts as off, until the rider gives a newer answer. A good answer on the morning of a workout wins over an earlier press.
- A workout that was moved or dropped this way is not a failed one. It never lowers the target and never counts toward a raise.
- Two presses in 14 days bring the suggestion of an easier week forward. It can still be ignored.

### Next target (reasoned; the step and the limits are practice)

The target starts from the power held in the last workout of the same type. The first row that fits applies.

| Last workout | Next target |
|---|---|
| None in six weeks | The lower of the last target and the starting share of today's FTP |
| Power fell over 4 percent from the first block to the last | 1 percent lower |
| Effort of 9 or 10 out of 10 at a set target | 1 percent lower |
| Cut short because it was too hard, or cut short twice in a row without another reason | 1 percent lower |
| Cut short otherwise | Same |
| Power fell 1 to 4 percent, effort of 8, a recovery check of hold or easy, or a raise within the last seven days | Same |
| All blocks done, power fell 1 percent at most, effort of 5 or less at a set target | 3 percent higher, also without a recovery check |
| All blocks done, power fell 1 percent at most, effort of 6 or 7, normal recovery | 1 percent higher |
| As above, without an effort rating or without a recovery check | 1 percent higher after two such workouts at the same target |

All blocks means 3 sets of 30/15s, 4 blocks of 8 minutes, or 3 blocks of 15 minutes. A set of 30/15s counts with 12 of its 13 repeats, and a longer block with 95 percent of its time.

In one trial with 19 cyclists, targets based on the average of an all-out interval session were finished far more often than targets based on a maximal test (8.3 against 44.2 percent of workouts ended early), with similar gains in fitness [4]. In another, the average effort for 4 x 8 minutes was 6.9 out of 10, asked 30 minutes later, when riders went as hard as they could sustain [5]. A rating of 7 therefore does not show that a rider could have gone harder. No trial was found that compares step sizes or limits for the fall in power.

### First workout of each three-week turn by feel (reasoned, checked in simulation only)

Turns are three weeks long and are counted from January 1, 2024. 30/15s and 4 x 8 minutes take turns. In each turn, the first workout of each type is ridden as hard as the rider can hold evenly to the end, without a set target. 3 x 15 minutes has no turns of its own, so the same three weeks are used for it. That is how it was simulated.

| Workout by feel | Next target |
|---|---|
| All blocks done, power fell 4 percent at most | The average of the blocks |
| As above, but the average is more than 6 percent from the last target | The last target plus or minus 6 percent |
| Two workouts by feel in a row within 3 percent of each other | The lower of the two averages, however far from the last target |
| Power fell over 4 percent | The average, but never above the last target |
| Blocks missing | The last target |

The 6 percent is a judgment. Pacing varies by about 1.5 percent and ability by about 2 percent from day to day. Together that is 2.5 percent, so 6 percent leaves room for two such differences and a small change in fitness. Without a target from the last six weeks, the starting share of FTP is used for comparison, with 10 percent of room, because riders differ more from it.

An effort of 9 or 10 is what riding by feel asks for, so it does not hold the result back. After that workout, the normal target rules apply. If it was not finished, they apply with the last target. If the rider is too tired that day, the workout by feel waits for the next one of that turn. It is not used in the two weeks before a main race. The rider can choose a set target for one workout or for all of them.

The simulation assumes that riders pace within about 1.5 percent. Riders who pace less evenly would get less steady targets, and this was not simulated.

### Finding the planned workout (tested on made-up and recorded rides)

The page keeps the workouts it plans for the coming days, with their targets. When a ride is recorded on such a day, the known format is looked for first: the number of efforts, their length, and the recoveries between them. A general search for any workout has to be strict to avoid mistakes. A search for one format can allow uneven power, a target that was missed by up to a tenth, and an FTP that is set too high.

- On made-up rides, nearly all planned workouts were found, also with 3 to 6 percent of slow changes in power and with an FTP set 10 percent too high. The general search found 0 to 30 percent of those. Decreasing intervals ridden 10 percent below the target were found in only a third of the rides.
- Steady and tempo rides were never taken for the workout. Hilly rides and group rides with many surges were taken for it in 0 to 2 of 40 cases, and in 7 of 40 for 4 x 3 minutes.
- When a ride has about the length of the planned workout and the workout can't be found, the day counts as hard, and the page asks whether the rider did it. "All" and "part" keep the day hard. "Something else" takes that back.

### Starting out (practice)

- With fewer than four weeks of rides, or fewer than four rides, the plan is a general week with at most one hard day. It has no workouts until the rider says that they already do them.
- Time above FTP makes a day hard only after four weeks with power, with an FTP estimate from intervals.icu, or with a number from the rider. An FTP from a handful of easy rides is too low, and an easy ride would then look hard.
- The usual week comes from the first suggestion and is kept. When riding differs from it by a clear amount for a month, the page offers a new one. Without this, missed rides made the next plan smaller each time, although the rider had chosen nothing.

### Easier days after a break, being sick, or a main race (practice)

| Before | Easier days |
|---|---|
| 10 to 20 days without a ride, or 4 or more sick days | A week with three quarters of the usual hours and at most one workout, none in the first 4 days |
| 21 days or more | A week with half the hours and no workout, then a week with three quarters and at most one |
| A main race | 3 days without a workout and with three quarters of the hours, or 5 days after 3 hours or more of racing |

A rider with fewer than 1.5 rides a week needs 21 days without a ride. Every one of these can be skipped, and skipping can be taken back. The numbers are common habits. No trial that compares them was found.

### Hard days (reasoned)

- A day is hard with a race, a workout, 10 minutes above FTP, or the rider's own tag for intervals. A tag for sweet spot work does not count by itself, and neither does a tag on a ride with less than 2 minutes above FTP, except for sprints.

- The suggestion is two hard days a week, races included.
- A third is added when the check is normal and the last two hard days were finished. Without a check it is only offered.
- A rider used to three keeps three unless the check says easy. "Used to three" means three or more hard days in at least five of the last eight full weeks, with riding in at least six of them (practice).
- On the Plan page, an earned third day is only offered, and the plan never goes above the number of hard days the rider is used to (one, two, or three).
- Riders can choose one, two, or three. Four never fits with no two hard days in a row and at most three workouts a week, so an earlier choice of four counts as three. Extra races are always allowed.
- A number chosen by the rider is never changed by these rules. Only an easier week the rider accepts lowers it, and only for that week.

The trials with cyclists cited here used two or three a week [4, 5]. A small trial with 26 recreationally active people who ran one, two, or three sessions a week found no clear differences between the groups. The groups with two and three improved more than the group with one, but the numbers were too small to be sure [6].

### Easier weeks (practice)

- After three normal weeks, an easier week is suggested from Monday to Wednesday: one hard day and one third fewer easy hours.
- Nothing changes unless the rider accepts.
- After "ignore," there is no second request for that week, and the next suggestion comes three weeks later at the earliest.
- A week with sickness, three or more lost days, or few hours counts as an easier week.
- Riders with a usual week under 5 hours get the suggestion only after a check of easy or two presses of "Too tired."

Easier weeks were part of every group in one of the trials above [5] and of the fixed plan in another [1], so those trials can't show whether they help.

### Before a main race (tested in trials)

For the 14 days before a main race, hours are half the usual. Power in hard workouts stays the same, with two blocks or sets in each, and there is no hard workout the day before. For a second main race within four weeks, this lasts 7 days. Pooled trials with trained endurance athletes support a cut of 41 to 60 percent with the same intensity and number of sessions [7]. Only 18 athletes were in tapers of 8 to 14 days. An equal share on each day, the two blocks, and the four-week limit are judgments. More than three main races in a year would take away much of the training, so the page can point that out.

## Example sentences

| Code | Sentence |
|---|---|
| `allNormal` | Your answers and your heart rate are normal, so the workout stays as planned. |
| `oneOff` | Your heart rate on easy rides is 5 bpm higher than in the two weeks before, so today's target stays the same. |
| `severalOff` | You rated your leg soreness 6 out of 7 and your heart rate is also high, so today is easy and the workout moves to Saturday. |
| `feelOff` | You rated your fatigue 6 out of 7, so today is easy. |
| `saidNo`, `tooTired` | You are too tired today, so the workout moves to Saturday. |
| `noData` | There is no recovery information, so this is your usual plan. |
| `first` | This is your first 4 x 8, so the target starts at 102 percent of your FTP. |
| `longGap` | Your last 4 x 8 was seven weeks ago, so the target starts lower. |
| `held` | You finished all four blocks at an effort of 6 out of 10, so the target goes up 3 W. |
| `heldTwice` | You held the last two workouts to the end, so the target goes up 3 W. |
| `secondNeeded` | You held your power to the end. One more workout like it raises the target. |
| `raisedLately` | The target went up less than a week ago, so it stays the same. |
| `light` | You finished every block at an effort of only 4 out of 10, so the target goes up 8 W. |
| `someFade` | Your power fell 2 percent by the last block, so the target stays the same. |
| `hard` | You rated the last workout 8 out of 10, so the target stays the same. |
| `tired` | Your recovery check was not normal, so the target stays the same. |
| `fell`, `veryHard` | Your power fell 5 percent by the last block, so the target goes down 3 W. |
| `cutShort` | You finished two of three sets, so the target stays the same. |
| `cutTooHard`, `cutTwice` | The last two workouts were cut short, so the target goes down 3 W. |
| `extraEarned` | Your recovery is normal and you finished your last two hard days, so a third one fits this week. |
| `extraOffered` | Two hard days are planned. You can add a third if you feel recovered. |
| `extraTired`, `extraUnfinished` | Your last workout was cut short, so there are two hard days this week. |
| `usedToThree` | You had three hard days in six of the last eight weeks, so three are planned. |
| `feelSet` | You averaged 374 W by feel, and that is the target until the next turn. |
| `feelLimited` | You averaged 400 W by feel, far from the 370 W expected, so the target changes by only 22 W. |
| `feelCut` | You finished 3 of 4 intervals by feel, so the target stays at 370 W. |
| `feelFell` | Your power fell 5 percent in the workout by feel, so its average is not used to raise the target. |
| `chosen` | You chose three hard days a week. |
| `threeWeeks` | You have had three normal weeks. Would you like an easier one? |
| `tooTired` (easier week) | You were too tired for two workouts in the last 14 days. Would you like an easier week? |
| `taper` | Your main race is in 9 days, so rides are half as long as usual. |

## Simulation

`node check/simulate_adapt.ts` runs the rules on made-up riders for 26 weeks. The results below are for 300 riders in each row, with the seed 20261216. Fitness in the simulation is set in advance, so it can't show that any plan improves fitness. Heart rate varies by 2 bpm from week to week and 1.5 bpm from ride to ride. Power a rider can hold varies by 2 percent from day to day. Tired riders have two weeks with 5 bpm higher heart rate, 5 percent less power, and answers 2 points worse. Riders accept half of the suggested easier weeks.

The pass marks were written before the first run, and those for the button before the runs that included it. The plans with a first workout by feel in each turn and with the extra day only offered were added after the first results. Three more things changed after that, and the simulation was run again: a newer answer wins over an earlier press, four hard days can't be chosen, and the average of a workout by feel is taken over within the limits above. The first and third of these changed the results by at most 1 percentage point in the tables on targets. Two rules changed after the first run. Two workouts cut short in a row now lower the target, because riders who answered nothing had 30 percent of their workouts over 3 percent too hard. The limit on hard days is now counted from Monday to Sunday, because an extra day late in one week canceled the first workout of the next. The size of the fall in power for very easy workouts was also corrected in the simulation.

On December 25, 2026, the simulation was run once more, after three rules on targets had changed: the 3 percent raise after an effort of 5 or less, two workouts by feel that agree, and a high effort that no longer holds back the result of a workout by feel. The tables hold these results. On the Plan page, targets stayed within 1 percent of ability in all three cases, as before.

### Recovery check

"By chance" is how often rested riders were told to hold or ride easy in the same seven days. Both columns are needed to judge a check.

| Check | Rested: workouts swapped a week | Rested: checks with hold | Rested: hold or easy within 7 days, by chance | Tired: hold or easy within 7 days | Tired: easy within 14 days |
|---|---|---|---|---|---|
| Feel and heart rate | 0.00 | 9% | 20% | 97% | 75% |
| Feel only | 0.11 | 0% | 11% | 95% | 100% |
| Heart rate only | 0.00 | 3% | 10% | 68% | 0% |
| Feel, heart rate, and HRV unrelated to fatigue | 0.02 | 20% | 40% | 97% | 81% |
| One question, "Ready?" | 0.03 | 0% | 2% | 70% | 90% |

The same check with feel and heart rate, with other assumptions:

| Assumption | Rested: checks with hold | Tired: hold or easy within 7 days | Tired: easy within 14 days |
|---|---|---|---|
| Heart rate 3 bpm higher when tired | 9% | 96% | 43% |
| Heart rate 3 bpm lower when tired | 9% | 95% | 4% |
| Heart rate varies by 3 bpm from ride to ride | 13% | 98% | 81% |
| Rested riders usually answer 4 and 4 | 18% | 100% | 82% |
| Answers only 1 point worse when tired | 9% | 84% | 47% |
| Always 4 and 4, whatever the state | 3% | 68% | 0% |
| Random answers from 2 to 6 | 41% | 89% | 48% |
| No answers | 3% | 68% | 0% |

### "Too tired" button

| Rider in two tired weeks | Hard workouts in those weeks | Workouts swapped a week, over all 26 weeks | Early suggestions of an easier week |
|---|---|---|---|
| Answers, never uses the button | 3.1 | 0.06 | 0.0 |
| Answers, uses the button | 2.2 | 0.14 | 0.6 |
| Does not answer, never uses the button | 4.7 | 0.00 | 0.0 |
| Does not answer, uses the button | 2.7 | 0.12 | 0.6 |

Rested riders who used the button pressed it 0.02 times a week and got no early suggestions.

### Targets

Each cell has three numbers: the average target against true ability over the last 13 weeks, the share of workouts over 3 percent too hard, and the share cut short.

| Plan | Fitness flat | Up 0.5 percent a week | Down 0.5 percent a week |
|---|---|---|---|
| Earlier rule (`nextTarget`) | +6.0%, 71%, 60% | +2.3%, 40%, 36% | +7.7%, 83%, 74% |
| New rules | +0.4%, 5%, 19% | -1.4%, 1%, 10% | +3.2%, 38%, 39% |
| New rules, first workout of each three-week turn by feel | +0.1%, 8%, 17% | -0.7%, 6%, 13% | +0.7%, 14%, 22% |
| Plan page: by feel every turn, answers only, third day only offered | +0.1%, 10%, 16% | -0.7%, 7%, 13% | +0.8%, 17%, 21% |
| Reset every three weeks from the last two workouts, with "Ready?" | -2.2%, 11%, 14% | -11.2%, 2%, 3% | +7.7%, 58%, 55% |
| Reset every three weeks by feel, with "Ready?" | 0.0%, 12%, 18% | -0.5%, 10%, 15% | +0.6%, 17%, 21% |
| Fixed plan | -2.2%, 10%, 14% | -11.2%, 2%, 3% | +7.9%, 58%, 56% |

"By feel" means a workout ridden as hard as the rider can hold evenly, and its average becomes the next target. The simulation assumes that riders pace this within about 1.5 percent, which favors these two plans.

When a trainer holds the power and the rider answers nothing, the new rules put 18 percent of workouts over 3 percent too hard, and 25 percent were cut short. The fall in power is hidden in that case, so the effort rating matters most there. With the rules on the Plan page, the shares were 11 and 17 percent.

### Changes from week to week

With the new rules, the number of hard days planned on Monday was different from the week before in 56 percent of weeks. Without the extra day it was 28 percent, and that part comes from accepted easier weeks. With the rules on the Plan page it was 33 percent. With the new rules, rested riders averaged 2.3 hard days a week, so "two, and a third when recovered" often becomes three.

| Rider | Hard days a week | Told to hold, per week | Told to ride easy, per week |
|---|---|---|---|
| Suggested number, used to two | 2.3 | 0.21 | 0.00 |
| Suggested number, used to three | 2.7 | 0.26 | 0.01 |
| Chose 3 | 2.7 | 0.26 | 0.01 |
| Chose 3, with a race every Wednesday | 2.7 | 0.17 | 0.01 |
| Chose 3, two tired weeks | 2.7 | 0.36 | 0.06 |
| Chose 3, with a race every Wednesday, two tired weeks | 2.7 | 0.23 | 0.05 |

In an earlier run, riders who chose four reached only 2.8. Four hard days every week do not fit when hard days are never back to back, and at most three interval workouts are planned in a week.

### "Used to three"

| Rider | 4 of 8 weeks needed | 5 of 8 | 6 of 8 |
|---|---|---|---|
| Two a week, with three in 1 week of 5 | 7% | 1% | 0% |
| Half the weeks two or fewer, half three | 63% | 36% | 14% |
| Three a week, with fewer in 1 week of 5 | 99% | 94% | 80% |
| Three a week, with an easier week every fourth | 99% | 88% | 53% |

Five of eight rarely mistakes a rider used to two, and still finds most riders used to three.

### Pass marks

| Pass mark | New rules | Result |
|---|---|---|
| A rested rider loses at most 0.25 workouts a week | 0.00 | Pass |
| A rested rider is told to hold at no more than 20 percent of checks | 9% | Pass, but 41% with random answers |
| At least 80 percent of tired riders are told to hold or ride easy within 7 days | 97% | Pass, with 20% by chance |
| At least 60 percent are told to ride easy within 14 days | 75% | Pass, but 4% to 47% when heart rate rises less or falls, or answers change less |
| Target within 2 percent of ability after the fourth workout | -0.1%, -1.8%, +1.8% (flat, up, down) | Pass |
| Target within 2 percent over the last 13 weeks | +0.4%, -1.4%, +3.2% | Fail when fitness falls |
| At most 10 percent of workouts over 3 percent too hard | 5%, 1%, 38% | Fail when fitness falls |
| At most 12 percent of workouts cut short | 19%, 10%, 39% | Fail when flat or falling. The fixed plan also fails, with 14% when flat |
| Number of hard days changes in at most 34 percent of weeks | 56% | Fail. 28% without the extra day |
| The full check catches 10 points more tired riders than "Ready?" without more false alarms | 97% against 70%, with 20% against 2% by chance | Fail |
| Button: at least a quarter fewer hard workouts when tired | 29% and 43% fewer | Pass |
| Button: at most 0.25 workouts a week lost when rested | 0.02 | Pass |
| Button: at most one early suggestion in 26 weeks when rested | 0.0 | Pass |

### Conclusions

- The new target rules are much steadier than the earlier one when fitness is flat. Raising the target by 3 percent after a workout with an effort of 5 or less removed most of the lag when fitness rises by 0.5 percent a week. They still lag when it falls.
- A first workout by feel in each three-week turn removes most of the lag that is left, at the cost of more workouts that are too hard when fitness is flat. The Plan page uses it.
- Feel alone passes every mark for the recovery check. Heart rate prevents some needless swaps but also keeps tired riders from an easy day when their heart rate is normal or low. HRV that says nothing mostly adds false alarms.
- The single question "Ready?" was slower to catch tired riders, with far fewer false alarms. By the pass mark set in advance, the full check was not shown to be better.
- An extra day that is offered, and not added to the plan by itself, keeps the plan steadier.

## On the Plan page

- The recovery check uses the rider's answers only. In the simulation, heart rate and HRV added little and caused more false alarms.
- A workout put off as too tired trades places with one easy day at least two days later. Other workouts stay where they are. The simulation uses the `easyOn` days of `planWeek()` instead, which can also move other workouts, so this difference was not simulated.
- All questions are optional. Marks and answers are kept for 28 days.

## Limitations

- The riders are made up. Real heart rate can vary more than assumed here, which means more false alarms.
- The link between fatigue, answers, and the button is an assumption. A different link would change the order of the checks.
- The effects of a race and an interval workout are treated as equal, whatever their length.
- The simulation assumes that every workout is found in the recording, and that riders do not miss planned rides. The error rates above hold only for that case.
- Easier days after a break, the general first week, and the question after a workout were checked with made-up riders, but no table above covers them.
- Workouts cut very short, with one set of 30/15s or fewer than three long blocks, are not recognized in the ride and do not change the target.
- For three days after a press of "Too tired," a workout is swapped again when no other signal is available, unless the rider gives a newer answer.
- The rules for hours before a main race, long gaps, and different indoor and outdoor power meters were not simulated.

## References

1. Nuuttila OP, Nummela A, Korhonen E, Häkkinen K, Kyröläinen H. Individualized endurance training based on recovery and training status in recreational runners. Med Sci Sports Exerc. 2022;54(10):1690-1701. doi:10.1249/MSS.0000000000002968
2. Manresa-Rocamora A, Sarabia JM, Javaloyes A, Flatt AA, Moya-Ramón M. Heart rate variability-guided training for enhancing cardiac-vagal modulation, aerobic fitness, and endurance performance: a methodological systematic review with meta-analysis. Int J Environ Res Public Health. 2021;18(19):10299. doi:10.3390/ijerph181910299
3. Saw AE, Main LC, Gastin PB. Monitoring the athlete training response: subjective self-reported measures trump commonly used objective measures: a systematic review. Br J Sports Med. 2016;50(5):281-291. doi:10.1136/bjsports-2015-094758
4. Bossi AH, Naumann U, Passfield L, Hopker J. Modelling inter-individual variability in acute and adaptive responses to interval training: insights into exercise intensity normalisation. Eur J Appl Physiol. 2024;124(4):1201-1216. doi:10.1007/s00421-023-05340-y
5. Sylta Ø, Tønnessen E, Hammarström D, Danielsen J, Skovereng K, Ravn T, Rønnestad BR, Sandbakk Ø, Seiler S. The effect of different high-intensity periodization models on endurance adaptations. Med Sci Sports Exerc. 2016;48(11):2165-2174. doi:10.1249/MSS.0000000000001007
6. Lenk M, Matzka M, Lauber L, Kunz P, Sperlich B. Impact of weekly frequency of high-intensity interval training on cardiorespiratory, metabolic, and performance measures in recreational runners: an exploratory study. Physiol Rep. 2025;13(18):e70573. doi:10.14814/phy2.70573
7. Wang Z, Wang Y, Gao W, Zhong Y. Effects of tapering on performance in endurance athletes: a systematic review and meta-analysis. PLoS One. 2023;18(5):e0282838. doi:10.1371/journal.pone.0282838
