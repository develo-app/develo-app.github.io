// Every choice that may have to change once real accounts have been connected, in one place.

/** The number intervals.icu gives the app. While it is empty, nothing can be connected and everything says so. */
export const CLIENT_ID = '2836'
export const BASE = 'https://intervals.icu'
export const SCOPE = 'ACTIVITY:READ'
/** The addresses registered with intervals.icu. A local address may use any port. */
export const RETURN_TO = ['https://develo-app.github.io/', 'http://localhost:5173/']

/** All riders together have 5,000 requests a day and 2,500 in 15 minutes, so each one is spent with care. */
export const DOWNLOAD = {
  /** 'zip' asks for many rides in one request. 'streams' asks for one ride at a time, up to `singlesADay`. */
  by: 'zip' as 'zip' | 'streams',
  /** Rides in one zip. 200 rides were 15 MB in a trial with a real account. After a failure the next zip has a fifth of them. */
  batch: 200,
  /** Rides in the zip that comes while nothing is here yet, so that a new rider sees something after a few seconds. */
  first: 20,
  /** A zip this small that fails is not tried again. Its rides are asked for one at a time. */
  smallest: 10,
  /** Zips in a row that can fail before the rest of the visit does without them. */
  zipFailures: 4,
  /** The most rides one browser asks for one at a time in a day. The rest follow on later days. */
  singlesADay: 50,
  recentYears: 2,
  /** Later visits read the list for this many days, which finds edits made in that time. Intervals.icu also changes its rolling
   *  estimates for about seven weeks back, and a ride with another threshold is read again. */
  recheckDays: 56,
  /** A list without most of the rides kept here looks like a mistake when it should have more than this many of them. */
  few: 5,
  /** After this many hours a second list that lacks the same rides is believed. */
  doubtHours: 24,
  /** An automatic start does nothing when the last check is newer than this. */
  recheckMinutes: 15,
  /** Rides kept in one step. */
  saveEvery: 10,
}

/** All of these are in milliseconds. */
export const TIMES = {
  /** Between the starts of two requests. */
  gap: 250,
  longest: { list: 90_000, zip: 300_000, one: 60_000, token: 20_000 },
  /** Waits after one failure in a row, two, and so on. After the last one the download ends until the next visit. */
  waits: { busy: [60_000, 300_000, 900_000], server: [3_000, 10_000, 30_000, 60_000, 120_000], unreachable: [3_000, 15_000, 60_000, 300_000] },
  /** Before the list is asked for once more after a refusal, which would otherwise end the connection. */
  refused: 5_000,
  /** Kept between visits after intervals.icu has said "too many requests" for the last time. */
  rest: 1_800_000,
  /** How often another tab hears that a download goes on, and how long it can hear nothing before it takes over. Phones freeze
   *  tabs in the background, and a frozen tab would hold up the others for good. */
  beat: 20_000, silence: 120_000,
  worker: 10_000,
}
