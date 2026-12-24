# Makes test/fixtures/reference.json: made-up rides, and what the R version of the
# calculations says about them. Needs a copy of the R code (the intervals repository):
#   INTERVALS_DIR=../intervals npm run fixtures
# Nothing here is anyone's real ride.
suppressMessages({library(data.table); library(jsonlite)})
R <- Sys.getenv("INTERVALS_DIR", "../intervals")
for (f in c("lib_submax.R", "lib_progress.R", "lib_power.R", "lib_race.R", "lib_sessions.R", "lib_debrief.R")) source(file.path(R, "R", f))
set.seed(20261217)

# ---- rides, second by second ----
ride <- function(steps, secs, noise, temp = NA, gaps = 0, slope = .33, rest = 60) {
  w <- rep(steps, each = secs); n <- length(w); target <- rest + slope * w; h <- numeric(n); h[1] <- 90
  for (i in 2:n) h[i] <- h[i - 1] + (target[i] - h[i - 1]) / 45
  cad <- round(rnorm(n, 85, 4)); coast <- if (noise > 20) sample(n, n / 12) else integer(0)
  w <- pmax(0, round(w + rnorm(n, 0, noise))); w[coast] <- 0; cad[coast] <- 0
  h <- round(h + rnorm(n, 0, .6)); if (gaps) h[sample(n, gaps)] <- NA
  data.table(t = seq_len(n) - 1L, watts = w, hr = h, cad = cad, temp = if (is.na(temp)) NA_real_ else round(temp + seq_len(n) / n * 3))
}
rides <- list(steady = ride(c(130, 160, 190, 220, 250), 480, 8, 18), outdoors = ride(c(140, 200, 170, 230, 150, 210), 420, 45, 24, gaps = 40),
              rough = ride(c(90, 300, 100, 280, 110), 400, 70), short = ride(150, 700, 5), no_temp = ride(c(170, 180, 175), 900, 12))
rides$steady[500:520, watts := NA]
rides_out <- lapply(rides, function(d) { w <- submax_windows(copy(d)); list(stream = as.list(d[, .(watts, hr, cadence = cad, temp)]), windows = w[, .(w, hr, kj, temp = temp_c, seW = se_w, seHr = se_hr)]) })

# ---- two years of steady windows ----
win <- rbindlist(lapply(1:104, function(k) {
  season <- 15 - 12 * cos(2 * pi * k / 52); fit <- 190 + 12 * (k > 70) + rnorm(1, 0, 4)
  rbindlist(lapply(seq_len(sample(1:5, 1)), function(j) {
    ind <- runif(1) < .4; tc <- if (ind) 20 else if (runif(1) < .1) NA else round(season + rnorm(1, 0, 4)); n <- sample(4:16, 1)
    hr <- 125 + rnorm(1, 0, 6) + cumsum(rnorm(n, .3, 4)); kj <- cumsum(runif(n, 25, 60)) + 90
    w <- fit + 2.8 * (hr - 130) - .004 * kj - (if (ind || is.na(tc)) 0 else .9 * (tc - 18)) + 8 * ind + rnorm(1, 0, 4) + rnorm(n, 0, 6)
    data.table(week = 2900L + k, ride = paste0("r", k, "_", j), indoor = ind, w = round(w, 2), hr = round(hr, 2), kj = round(kj, 2), temp_c = tc, se_w = round(runif(n, 2, 12), 3), se_hr = round(runif(n, .3, 2), 3))
  }))
}))
work <- copy(win)[, n := week]; work[, week := as.Date("2024-01-01") + 7L * (n - 2901L)]
HR <- 130; SUBMAX_HR_REF <- HR   # submax_week() reads its default when it is called
corr <- submax_corrections(work, NA, skip_months = integer(0))
wk <- work[, submax_week(.SD, b_pool = corr$b_pool, b_temp = corr$b_temp, temp_ref = corr$temp_ref, indoor_off = corr$indoor_off), by = .(week = n)][order(week)]

# ---- the answer ----
series <- lapply(c(flat = 0, up = 35, down = -35), function(ch) { y <- round(200 + prog_simulate(110, change = ch, start = 55), 3); looks <- seq(20, 110, 4)
  list(week = seq_along(y), power = y, looks = prog_answers(seq_along(y), y, looks)) })
calm <- round(200 + rep(c(-1.5, 1.5), 55), 3); y3 <- round(200 + prog_simulate(176, change = 25, start = 60), 3)
series$long <- list(week = seq_along(y3), power = y3, long = TRUE, looks = prog_answers(seq_along(y3), y3, seq(100, 176, 4), PROG_LONG))
series$calm <- list(week = 1:110, power = calm, looks = prog_answers(1:110, calm, seq(20, 110, 4)))

# ---- workouts and climbs ----
part <- function(w, secs) rep(w, secs)
workouts <- list(
  eights = c(part(150, 900), rep(c(part(285, 480), part(130, 120)), 4), part(140, 600)), fives = c(part(150, 900), rep(c(part(310, 300), part(130, 180)), 5), part(140, 600)),
  fifteens = c(part(150, 900), rep(c(part(258, 900), part(130, 240)), 3), part(140, 600)), micro = c(part(150, 900), rep(c(rep(c(part(330, 30), part(140, 15)), 13), part(120, 180)), 3), part(140, 600)),
  uneven = c(part(150, 900), part(300, 300), part(130, 60), part(290, 310), part(130, 500), part(300, 290), part(130, 200), part(240, 300), part(140, 600)), easy = part(170, 4000))
set_out <- lapply(workouts, function(w) { n <- length(w); w <- pmax(0, round(w + rnorm(n, 0, 7))); h <- round(100 + .25 * stats::filter(w, rep(1 / 60, 60), sides = 1)); h[is.na(h)] <- 100
  s <- find_set(w, as.numeric(h), 275); list(watts = w, hr = as.numeric(h), kind = if (is.null(s)) NA else s$kind, label = if (is.null(s)) NA else s$label, blocks = if (is.null(s)) list() else s$reps) })
course <- function(n, seed) { set.seed(seed); v <- pmax(0, 7 + 2 * sin(seq_len(n) / 300) + rnorm(n, 0, .5)); v[900:930] <- 0; d <- cumsum(v)
  a <- 250 + 90 * pnorm((d - 4000) / 700) - 80 * pnorm((d - 9000) / 900) + 35 * pnorm((d - 12000) / 250) + 8 * sin(d / 900) + if (n > 3000) .05 * pmax(0, d - 15000) else 0
  data.table(watts = round(180 + rnorm(n, 0, 25)), hr = round(135 + rnorm(n, 0, 2)), dist = round(d, 1), alt = round(a, 1)) }
climb_out <- lapply(list(short = course(2600, 7), long = course(4200, 8)), function(st) { st[, `:=`(t = seq_len(.N) - 1L, mi = dist / 1609.344)]; st[5:9, alt := NA]; cl <- find_climbs(st); sig <- climb_signature(st, cl); tt <- terrain_table(st, terrain_of(st, cl))
  list(watts = st$watts, hr = st$hr, meters = st$dist, altitude = st$alt, climbs = sig, terrain = tt[, .(terrain, secs, watts, hr)]) })
cat("workouts:", sapply(set_out, `[[`, "label"), " climbs:", sapply(climb_out, function(x) NROW(x$climbs)), "\n")

out <- list(note = "Made-up data. Written by check/make_fixtures.R.", rides = rides_out, hrRef = HR,
            windows = as.list(win), corrections = as.list(corr), weeks = wk[, .(week, trusted, n_win, n_rides, n_band, slope = b_deming, power = p_ref)], series = series, workouts = set_out, courses = climb_out)
write_json(out, "test/fixtures/reference.json", digits = NA, na = "null", auto_unbox = TRUE)
cat("windows per ride:", sapply(rides_out, function(r) nrow(r$windows)), " trusted weeks:", sum(wk$trusted), "of", nrow(wk), "\n"); print(corr)
print(lapply(series, function(s) table(s$looks$answer)))
