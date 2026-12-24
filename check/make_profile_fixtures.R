# Makes test/fixtures/profile.json: made-up riders, and the fitness profile the R version gives
# for each. Needs a copy of the R code (the intervals repository):
#   INTERVALS_DIR=../intervals Rscript check/make_profile_fixtures.R
# Nothing here is anyone's real riding.
suppressMessages({library(data.table); library(jsonlite)})
R <- Sys.getenv("INTERVALS_DIR", "../intervals")
for (f in c("lib_status.R", "lib_power.R")) source(file.path(R, "R", f))
set.seed(20261219)
TODAY <- as.Date("2026-12-16"); DAYS <- 42L; NEAR <- .95
iso <- function(d) as.character(d)
mark <- function(v, d) if (is.na(v)) NULL else list(v, iso(d))

# ---- best efforts: the R rule as it is, and the same rule as of earlier days ----
# R counts any late effort as a test. Here late efforts follow the 95 percent rule as well, which is
# .best_effort_row() with any_counts = FALSE, the rule R has for the other efforts.
test_at <- function(s, end) { r <- .setting_rows(s, end, DAYS, NEAR, FALSE); if (is.null(r) || !r$tested) NULL else mark(r$value, r$when) }
power_answer <- function(x, ends) {
  x <- x[!is.na(value)]; r <- .best_effort_row(x, TODAY, DAYS, NEAR, any_counts = FALSE); if (is.null(r)) return(NULL)
  ind <- r$setting == "Indoor"; s <- x[indoor == ind]; o <- x[indoor != ind]
  other <- if (nrow(o)) { q <- .setting_rows(o, TODAY, DAYS, NEAR, FALSE); list(mark(q$value, q$when), max(o$value)) }
  list(indoor = ind, now = mark(r$value, r$last_test_date), current = r$tested, best = mark(r$all_best, r$all_best_date), yearAgo = test_at(s, TODAY - 365),
       history = lapply(ends, function(e) test_at(s, TODAY - e)), other = other)
}
easy_answer <- function(w, ends) {
  r <- efficiency_row(w[, .(date = d, ef_adj = value)], TODAY, DAYS); if (is.null(r)) return(NULL)
  list(now = mark(r$value, r$last_test_date), current = r$tested, best = mark(r$all_best, r$all_best_date), yearAgo = if (is.na(r$year_ago)) NULL else r$year_ago,
       history = lapply(ends, function(e) { h <- r$history[window_end == TODAY - e]; if (nrow(h)) mark(h$value, h$date) }))
}
rider <- function(kind) {
  days <- switch(kind, long = 1100, two = 800, new = 70, few = 70, lapsed = 1000, indoors = 500, rare = 900); n <- switch(kind, few = 5, rare = 14, round(days / 4))
  x <- data.table(d = TODAY - sort(sample(0:days, n, replace = TRUE), decreasing = TRUE)); if (kind == "lapsed") x <- x[d < TODAY - 400]
  n <- nrow(x); hard <- function(p = .12) ifelse(runif(n) < p, runif(n, .93, 1.03), runif(n, .5, .9)); form <- 1 + .06 * sin(as.numeric(x$d) / 90)
  # Whole watts, so equal values come up and are settled by date. Some rides are too short for some lengths.
  w <- function(top, p = 0) ifelse(runif(n) < p, NA, round(top * form * hard()))
  x[, `:=`(indoor = if (kind == "indoors") TRUE else runif(n) < .5, s5 = w(sample(40:110, 1) * 10), s60 = w(sample(250:600, 1)), s300 = w(sample(180:420, 1), .1), s1200 = w(sample(150:360, 1), .3), late = w(sample(150:350, 1), .8))][, s15 := round(s5 * .85)]
  # One reading for most weeks, dated by the last ride of the week.
  x[, week := (as.integer(d) - 4L) %/% 7L]; wk <- x[, .(d = max(d)), by = week][runif(.N) < if (kind == "rare") .5 else .8][, value := round(200 + 20 * sin(week / 20) + rnorm(.N, 0, 5), 2)]
  ends <- rev(seq(0, as.integer(TODAY - min(x$d)), DAYS)); pw <- function(k) power_answer(x[, .(d, indoor, value = get(k))], ends)
  want <- list(sprint = pw("s5"), oneMinute = pw("s60"), fiveMinutes = pw("s300"), threshold = pw("s1200"), easy = easy_answer(wk, ends), late = pw("late"))
  list(kind = kind, ends = lapply(ends, function(e) iso(TODAY - e)), rides = lapply(seq_len(n), function(i) list(iso(x$d[i]), x$indoor[i], x$s5[i], x$s15[i], x$s60[i], x$s300[i], x$s1200[i], x$late[i])),
       weeks = lapply(seq_len(nrow(wk)), function(i) list(wk$week[i], wk$value[i])), want = want[!vapply(want, is.null, NA)])
}
riders <- lapply(rep(c("long", "two", "new", "few", "lapsed", "indoors", "rare"), c(2, 2, 10, 10, 4, 3, 8)), rider)

# ---- five minutes after much work, on rides kept as runs of equal power ----
late <- lapply(1:40, function(i) { k <- sample(20:60, 1); secs <- sample(5:400, k, replace = TRUE); w <- sample(0:450, k, replace = TRUE); kj <- sample(seq(200, 1800, 50), 1)
  r <- late_effort(rep(w, secs), kj, 300); list(secs = secs, watts = w, after = kj, want = if (is.null(r)) NULL else list(r$watts, r$kj_before)) })

write_json(list(note = "Made-up data. Written by check/make_profile_fixtures.R.", today = iso(TODAY), riders = riders, late = late), "test/fixtures/profile.json", digits = NA, na = "null", null = "null", auto_unbox = TRUE)
got <- rbindlist(lapply(riders, function(r) rbindlist(lapply(names(r$want), function(k) data.table(part = k, current = r$want[[k]]$current, ago = !is.null(r$want[[k]]$yearAgo), gaps = sum(vapply(r$want[[k]]$history, is.null, NA)))))))
print(got[, .(riders = .N, current = sum(current), year_ago = sum(ago), empty_windows = sum(gaps)), by = part])
cat("late efforts:", sum(!vapply(late, function(l) is.null(l$want), NA)), "of", length(late), " size:", round(file.size("test/fixtures/profile.json") / 1e3), "kB\n")
