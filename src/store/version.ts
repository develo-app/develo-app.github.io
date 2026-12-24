/** The version of the calculations that turn a recording into a RideSummary. Every kept ride carries the version it was made
 *  with. The seconds of a ride are not kept, so a ride made with an older version has to be read from its source again:
 *  downloaded from intervals.icu, or opened again by the rider when it came from a file.
 *
 *  Add 1 when a change makes summarize() give a different result for the same recording. That includes a new or renamed field,
 *  a changed cutoff in windows.ts, workouts.ts, climbs.ts, facts.ts, endurance.ts, lines.ts or places.ts, and a changed way of
 *  filling in the fields that are added to the summary after summarize(), such as `ftpAfter`.
 *  Leave it alone when the change only affects what is worked out from finished summaries, such as evaluate(), the plan, or a
 *  page. Raising it makes every rider download every ride again, so several changes are best released together.
 *  Never lower it and never use a number twice.
 *
 *  test/store-version.test.ts fails when the summaries of a few made-up rides change while this number stays the same. Those
 *  rides do not reach every part of the calculations, so passing that test does not settle the question.
 *
 *  This is separate from SCHEMA in database.ts, which changes only when the shape of the database itself does. */
export const CALCULATIONS = 2
