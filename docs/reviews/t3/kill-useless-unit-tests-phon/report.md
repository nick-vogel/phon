# Test purge: numbers from before and after

Measured on 2027-01-01. "Before" is `main` at e04d7e0, "after" is this branch. Its times are from efdbf30. The commits after that add nine small rows and two requests in one test, and no wait.

## The short answer

- **CI is faster.** The median wall time went from 60 s (8 runs) to 53.5 s (10 runs), one set measured right after the other. Over the 60 newest green pull request runs up to then, it was 63 s.
- **About 2% of the tests could go, not half.** 35 of 2,092 went, and 12 more became 3. With 10 new cases for the CI check, the count is now 2,058.
- **Local test time did not change** by more than the noise.
- **Three flaky tests are fixed.**

## CI wall time

Wall time runs from the first job's creation to the last job's end, without the "Look for an open pull request" job.

| Set                                                                  | n   | Median | Range      | Longest job, median | All jobs added up, median |
| -------------------------------------------------------------------- | --- | ------ | ---------- | ------------------- | ------------------------- |
| Before: the newest green pull request runs, 2026-12-30 to 2027-01-01 | 60  | 63 s   | 45 to 78 s | 48 s (app)          | 122 s                     |
| Before: 8 reruns of pull request #242's run, 17:00 to 17:08 UTC      | 8   | 60 s   | 50 to 64 s | 49.5 s              | 120.5 s                   |
| After: 10 attempts of one run, 16:48 to 16:59 UTC                    | 10  | 53.5 s | 42 to 58 s | 36.5 s              | 179.5 s                   |

The 60 runs had different changes and hours, so the 8 reruns are the fair comparison: 6.5 s less at the median. The ten attempts are of a push run, since the branch had no pull request yet. It runs the same jobs. The ranges overlap, so a single run can still be slower than an old one.

**What held CI up:** the slowest job, which was the app's. Its router tests and the Worker's tests now run on two runners each, and the unit tests run beside the lint. Jest uses the runner's four cores. The rate-limit test file, which can wait up to 15 s for the next minute, starts first.

**What holds it up now:**

- **Setup.** Checkout, Node and the install take a median of 15 s before a job's first check (60 jobs of the 10 attempts), about as long as its tests. Another shard pays that again, so more shards would likely help little. That was not measured.
- **Late runners.** In 7 of the 10 attempts one or two jobs started 13 to 22 s after they were created. The 3 attempts without one took 42, 42 and 55 s. In the old layout that was 1 of the 8 reruns, and 23 of the 60 earlier runs. More jobs give more chances for a late one, which is the likely reason, not measured.

**The cost:** the jobs of one run add up to about half as much again (179.5 s, before 120.5 s).

Merging jobs was weighed in a simulation that draws from the start delays and step times of the ten attempts. Its medians: 51.5 s for this layout (53.5 s measured), 54.5 to 55.5 s with five jobs, 57.5 s with four, and 61.5 s for the old one (60 s measured).

## Local test time

Eleven rounds of every suite on each side, in turn, on one Mac that other work kept busy. The first round of each side is left out.

|                        | Before (n = 10) | After (n = 10) |
| ---------------------- | --------------- | -------------- |
| Wall time, median      | 43.2 s          | 42.2 s         |
| Processor time, median | 160.7 s         | 156.5 s        |
| Failed tests           | 0               | 0              |

The saving per pair of rounds had a median of 1.6 s and ran from 24 s slower to 36 s faster, so it is noise.

## Failures and flakes

**The ten-times run found no flake.** Eleven rounds on `main`, under a load of 22 to 168, had no failed test.

**CI from 2026-12-02 to 2027-01-01:** 729 runs. 353 ran the checks and passed, 15 failed and 15 were cancelled. The other 346 were push runs that stood down for an open pull request: 27 by their job lists, and 319 by their length, under 25 s. The 15 failures:

| Cause                                                                             | Runs  |
| --------------------------------------------------------------------------------- | ----- |
| A new or changed test that was itself wrong in CI: no git author (4), Node 24 (3) | 7     |
| Lint or format                                                                    | 3     |
| Type check, both on one commit                                                    | 2     |
| **Nothing was broken (a flake)**                                                  | **2** |
| A test that caught a real mistake                                                 | 1     |

So 2 of the 368 runs that ran the checks to an end failed for no good reason. None of the 15 caught a bug in the product.

Three flakes are fixed, the two from CI and one from local runs. Each fails on `main` when its cause is recreated, and passes here under the same condition:

- **The rotated push token.** The fake phone could announce its first token after the rotation. With that event held back 80 ms, two tests failed every time before the fix, and all nine pass after it. The test of a rotation during a registration now holds that registration open itself, where a timer of 50 ms could end first.
- **The dev server's port.** Another process could take the port between the test's pick and the server's start. With the port held, the test fails on `main` with "Address already in use". Wrangler now picks the port.
- **The 101 pushes.** They ran past a 2 s limit, seen twice, only in local runs. With each push request held back 2.5 s, the test fails on `main` at 2 s. The limit is now 10 s, and the wait still ends when they arrive.

The models labelled 20 other local runs as a flake or a busy machine. At least 8 of them hit a 5 s time limit, which earlier commits raised to 30 or 60 s (2026-12-27 and 2026-12-29). Others ran in a broken copy or a stale install. This branch changes nothing for them, and none came back in the eleven rounds.

## Good tests

A search of the same 30 days found 635 failed local test runs. Small models read the 480 whose test name matched a test file, from 154 agent transcripts, and named each cause. These labels are an estimate.

| Cause                                                | Runs  |
| ---------------------------------------------------- | ----- |
| Someone broke the code on purpose, to check the test | 208   |
| Red before the fix or feature was written            | 180   |
| Unclear                                              | 58    |
| Flake or a busy machine                              | 20    |
| The test was out of date                             | 11    |
| **Caught a mistake nobody meant to make**            | **3** |

All three catches are by the same test, `scripts/lib/repo-root.test.mjs`, and the one in CI is one of these three, seen there too. 676 tests went red at least once against a mistake, a bug, a missing behaviour or a deliberate break. Three of them are ownership rows cut below, and the other 673 are listed in [good-tests.md](good-tests.md). Codex sessions are not in it.

## What went, and why

Small models marked 1,392 of the other tests in 15 batches: 1,297 keep, 69 trim, 26 delete. Another 24 were not marked: 18 matched no file, and 6 share a name with another test. I read each trim and delete before acting on it and turned many down. A search for snapshot tests, tests with no assertion, and tests only for a removed feature found none. Earlier trims (phon#63, phon#163) had already taken that kind.

**Fourteen whole tests:**

| Test                                                  | Reason                                                                                                                                              |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `channel-messages`: an author the list does not name  | "shows a former member on the left as Former member" holds the same row                                                                             |
| `channel-preview`: first name, then the text          | "previews the last message and its time" in `channel-list` holds the same line                                                                      |
| `notice-banner`: could not be loaded while connected  | "puts another notice under the connection one" holds it                                                                                             |
| `read-marker`: a message that has just arrived        | "sends a newer message when it comes on screen" takes the same path                                                                                 |
| `slow-network`: a list that never loaded              | "says it could not be loaded when it failed, and a pull asks again" in the same file                                                                |
| `gifs`: 502 when KLIPY fails                          | Trending and search share one handler, and "answers 502 when KLIPY returns a malformed payload, error status, or network error" holds it for search |
| `release-config`: bundle ID and package name          | Repeats a fixed value                                                                                                                               |
| `theme`: wallpaper and gradient off                   | Repeats a fixed value                                                                                                                               |
| `theme`: fails text below 4.5:1                       | Tests the test's own helper                                                                                                                         |
| `network`: two tests of path stubs                    | Test the test's own helper                                                                                                                          |
| `with-env`: project folder from `package.json`        | "names the project's file in the secrets repo when it exists" holds it                                                                              |
| `with-env`: `dev:app` arguments, and the package list | Repeat fixed values                                                                                                                                 |

**Twenty-one table rows** that take a path another row takes:

| Rows                                                    | The row that stays                                                     |
| ------------------------------------------------------- | ---------------------------------------------------------------------- |
| `device-ownership` (14): a read that fails after it ran | The same read failing before it ran, which leaves the same state       |
| `images`: `text/plain`                                  | `image/heic` and `image/svg+xml`                                       |
| `live-messages`: an empty body                          | A body of only spaces                                                  |
| `history`: `00:07`                                      | `12:34`                                                                |
| `check-private-terms`: `-- --range`                     | `-- --stdin`                                                           |
| `check-release-tag`: a later release the same day       | A tenth release, by number and not by text                             |
| `gate`: `audit: ` with a space at the end               | `audit:`                                                               |
| `scratch-tree`: `packages` without an install           | "refuses a folder of packages that leads out of it and is still empty" |

**Twelve rows became three tests**, with every case kept: nine @mention rows in the composer are two tests, and three methods that answer 405 on `/devices` are one.

**Ten new rows** fail when CI leaves out tests: part of a package's tests, the script tests, a shard, a step that is skipped, or a job whose result the required check does not read.

**Two assertions that could not fail are gone**, one in `channel-messages` and one in `scratch-tree`.

**Two tests got stronger.** One in `registry-load` passed on `undefined`. One in `read-marker` now compares with the photo list's real ID.

**What the cuts were checked with:** 13 deliberate breaks, mostly in the product code behind the app's and the server's removed duplicates. The remaining tests caught 12. The one they missed, a bad KLIPY status that is ignored, is missed by `main`'s tests too. The ownership rows, the script rows and the fixed values were judged by reading the code.

**What the review put back:** the first review found three rows and one assertion that were the only guard against a break, in `scratch-tree`, `smoke-check`, `images` and `channel-messages`. They are back, and each fails again on its break.

**What nothing checks now:** the bundle ID and package name, the wallpaper setting, the `dev:app` arguments, and a folder added to the package list. Each test only repeated the value.

No under-13, sign-in, session, permission or migration test was cut. For push notifications, only the 14 ownership rows above went. The eval task that asks for green tests still works: each of its three planted bugs turns `pnpm test:unit` red. Full eval sessions were not run.
