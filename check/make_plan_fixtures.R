# Makes test/fixtures/plan.json: made-up weeks, and the plan the R version gives for each.
# Needs a copy of the R code (the intervals repository):
#   INTERVALS_DIR=../intervals Rscript check/make_plan_fixtures.R
# Nothing here is anyone's real week.
suppressMessages({library(data.table); library(jsonlite)})
R <- Sys.getenv("INTERVALS_DIR", "../intervals")
for (f in c("lib_sessions.R", "lib_zwo.R", "lib_week_plan.R")) source(file.path(R, "R", f))
set.seed(20261218)
stretch <- stretch_of(NULL); pick <- function(x, n = 1, ...) x[sample.int(length(x), n, ...)]
rows <- function(d, cols) unname(lapply(seq_len(nrow(d)), function(i) unname(lapply(cols, function(k) d[[k]][i]))))

# ---- weeks ----
KINDS <- c("usual", "races", "away", "underway", "moved", "anything")
make_case <- function(i) {
  kind <- KINDS[(i - 1) %% length(KINDS) + 1]; wild <- kind == "anything"; start <- as.Date("2026-09-01") + sample(0:420, 1)
  S <- list(hours = setNames(pick(if (wild) c(0, .25, .5, .75, 1, 1.1, 1.5, 2, 3, 5) else c(0, 1, 1.25, 1.5, 1.75, 2, 2, 3), 7, replace = TRUE), WP_DAYS), total_h = pick(if (wild) c(1, 3, 5.5, 9.3, 14, 25) else seq(4, 14, .5)),
            max_ride_h = pick(if (wild) c(.75, 1, 2.2, 6) else c(1.5, 2, 3, 4)), max_hard = if (wild) sample(0:5, 1) else sample(1:3, 1), hard_days = WP_DAYS[sort(sample(7, if (wild) sample(0:6, 1) else sample(2:3, 1)))])
  k <- if (kind == "usual") 0 else if (wild) sample(0:8, 1) else sample(1:4, 1)
  what <- switch(kind, races = c("race", "race", "race", "limited"), away = c("off", "ill", "ill", "limited"), moved = c("pin_hard", "pin_easy", "dropped", "race"), c("race", "off", "ill", "limited", if (wild) c("pin_hard", "pin_easy", "dropped")))
  w <- pick(what, k, replace = TRUE)
  cal <- data.table(date = start + sample(-3:9, k, TRUE), what = w, name = as.character(ifelse(w == "race", pick(c("Hill race", "Crit", NA), k, replace = TRUE), ifelse(w == "pin_hard", pick(names(WP_SESSIONS), k, replace = TRUE), NA_character_))),
                    hours = as.numeric(ifelse(w %in% c("race", "pin_hard", "pin_easy"), pick(c(NA, 1, 1.5, 4), k, replace = TRUE), NA_real_)))
  m <- if (kind == "usual") sample(0:2, 1) else if (wild) sample(0:12, 1) else sample(2:7, 1)
  done <- data.table(date = start - sort(sample(1:13, m)), hours = if (wild) round(runif(m, .2, 4), 3) else pick(c(.75, 1, 1.5, 2), m, replace = TRUE)); done[, type := pick(c("race", names(WP_SESSIONS), NA, NA, NA), m, replace = TRUE)][, hard := !is.na(type) | runif(m) < .15]
  list(kind = kind, start = start, S = S, cal = cal, done = done, easy = if (runif(1) < .2) start else as.Date(character()))
}
cases <- lapply(1:600, make_case); whys <- character(); spoiled <- list()
out <- lapply(seq_along(cases), function(i) { x <- cases[[i]]
  P <- plan_week(x$start, x$S, x$cal, x$done, stretch, easy_on = x$easy); f <- plan_faults(P, x$start, x$S, x$cal, x$done); if (length(f)) stop("case ", i, ": ", paste(f, collapse = "; "))
  whys <<- union(whys, P$why)
  # Every third plan is also spoiled, so finding faults is compared as well.
  if (i %% 3 == 0) { Q <- copy(P); j <- sample(7, 1); switch(sample(5, 1), Q[j, kind := "hard"], Q[j, hours := hours + 2.5], Q[j, `:=`(kind = "easy", session = "Easy", hours = 1)], Q[j, kind := "race"], Q <- Q[-j])
    spoiled[[length(spoiled) + 1]] <<- list(i - 1L, rows(Q[, .(at = as.integer(date - x$start), kind, session, hours)], c("at", "kind", "session", "hours")), I(as.character(plan_faults(Q, x$start, x$S, x$cal, x$done)))) }
  list(type = x$kind, start = x$start, hours = unname(x$S$hours), total = x$S$total_h, longest = x$S$max_ride_h, most = x$S$max_hard, days = I(x$S$hard_days), easy = length(x$easy) > 0,
       cal = rows(x$cal[, at := as.integer(date - x$start)], c("at", "what", "name", "hours")), done = rows(x$done[, at := as.integer(date - x$start)], c("at", "hours", "hard", "type")),
       plan = rows(P[, w := match(why, whys) - 1L], c("kind", "session", "hours", "w")))
})

# ---- stretches, targets, workouts, and Zwift files ----
days <- as.Date("2023-11-01") + seq(0, 1500, 10); turns <- data.table(date = as.character(days), type = vapply(seq_along(days), function(i) stretch(days[i]), ""))
targets <- lapply(1:120, function(i) { type <- pick(names(SESSION_STEP)); n <- sample(0:3, 1)
  d <- data.table(date = as.Date("2026-06-01") + sample(0:90, n), first_w = round(runif(n, 150, 420), sample(0:2, 1)) + pick(c(0, .5)), fade_pct = pick(c(-3, 0, 1, 1.01, 2.5, 4, 4.01, 9), n, replace = TRUE)); s <- sample(150:400, 1)
  list(type = type, start = s, done = rows(d[, date := as.character(date)], c("date", "first_w", "fade_pct")), target = unname(next_target(type, s, d[, date := as.Date(date)]))) })
g <- rbind(CJ(session = names(WP_SESSIONS), hours = c(1, 1.25, 1.5, 2), ftp = c(187, 265, 342), sorted = FALSE), CJ(session = "Easy", hours = c(.5, .75, 1.1, 2, 4), ftp = c(95, 187, 265, 342), sorted = FALSE))
g[, watts := fifelse(session == "Easy", NA_real_, round(ftp * runif(.N, .85, 1.2)))]
workouts <- lapply(seq_len(nrow(g)), function(i) { s <- workout_steps(g$session[i], g$watts[i], g$hours[i], g$ftp[i]); list(session = g$session[i], watts = g$watts[i], hours = g$hours[i], ftp = g$ftp[i], secs = s$secs, w = s$watts, hard = which(s$hard) - 1L, text = as.list(setNames(s$text, seq_along(s$text) - 1))[nzchar(s$text)]) })
f <- list(c("30/15", 330, 1.5, 280, 283), c("4 x 8", 288, 1.5, 280, 320), c("3 x 15", 165, 1.25, 180, 320), c("Easy", NA, 2, 280, 283), c("4 x 8", 243, 1, 236, 251))
files <- lapply(f, function(v) { n <- as.numeric(v[-1]); title <- if (v[1] == "Easy") "Easy" else WP_SESSIONS[[v[1]]]
  x <- plan_workout_file(data.frame(date = "2027-02-02", title = title, session = v[1], watts = n[1]), workout_steps(v[1], n[1], n[2], n[3]), n[4]); list(session = v[1], watts = n[1], hours = n[2], ftp = n[3], zwift = n[4], date = "2027-02-02", file = x$file, xml = x$xml) })

write_json(list(note = "Made-up data. Written by check/make_plan_fixtures.R.", whys = whys, weeks = out, spoiled = spoiled, turns = turns, targets = targets, workouts = workouts, files = files), "test/fixtures/plan.json", digits = NA, na = "null", auto_unbox = TRUE)
cat(length(out), "weeks:"); print(table(vapply(cases, `[[`, "", "kind"))); print(table(unlist(lapply(spoiled, `[[`, 3)))); print(whys)
cat("hard days planned:", table(unlist(lapply(out, function(x) sum(vapply(x$plan, function(d) d[[1]] == "hard", NA))))), " size:", round(file.size("test/fixtures/plan.json") / 1e3), "kB\n")
