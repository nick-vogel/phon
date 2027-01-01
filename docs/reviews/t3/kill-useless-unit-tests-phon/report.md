# Test purge: numbers from before and after

Measured on 2027-01-01. "Before" is `main` at e04d7e0, "after" is this branch at efdbf30.

## The short answer

- **CI is faster.** The median wall time went from 60 s to 53.5 s, measured within half an hour of each other. Over the 60 newest green pull request runs up to then, it was 63 s.
- **About 2% of the tests could go, not half.** 2,092 tests became 2,049.
- **Local test time did not change** by more than the noise.
- **Three flaky tests are fixed.**

## CI wall time

Wall time runs from the first job's creation to the last job's end, without the "Look for an open pull request" job.

| Set                                                                  | n   | Median | Range      | Longest job, median | All jobs added up, median |
| -------------------------------------------------------------------- | --- | ------ | ---------- | ------------------- | ------------------------- |
| Before: the newest green pull request runs, 2026-12-30 to 2027-01-01 | 60  | 63 s   | 45 to 78 s | 48 s (app)          | not read                  |
| Before: 8 reruns of pull request #242's run, 17:00 to 17:08 UTC      | 8   | 60 s   | 50 to 64 s | 49.5 s              | 120.5 s                   |
| After: 10 attempts of one run, 16:48 to 16:59 UTC                    | 10  | 53.5 s | 42 to 58 s | 36.5 s              | 179.5 s                   |

The 60 runs had different changes and hours, so the 8 reruns are the fair comparison: 6.5 s less at the median. The ranges overlap, so a single run can still be slower than an old one.

**What held CI up:** the slowest job, which was the app's. Its router tests and the Worker's tests now run on two runners each, and the unit tests run beside the lint. Jest uses the runner's four cores. The rate-limit test file, which can wait up to 15 s for the next minute, starts first.

**What holds it up now:**

- **Setup.** A job spends about 18 s on checkout, Node and the install before its first test, which is more than most jobs then spend on tests. More shards would not help much.
- **Late runners.** In 7 of the 10 attempts one or two jobs started 13 to 22 s after they were created. The 3 attempts without one took 42, 42 and 55 s. In the 8 reruns of the old layout, 1 had a late job. More jobs give more chances for a late one, which is the likely reason, not measured.

**The cost:** the jobs of one run add up to about half as much again (179.5 s, before 120.5 s).

Merging jobs was weighed in a simulation that draws from the measured start delays and step times. Its medians: 51.5 s for this layout, 54.5 to 55.5 s with five jobs, 57.5 s with four, and 61.5 s for the old one.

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

**CI from 2026-12-02 to 2027-01-01:** 729 runs, of which 699 passed, 15 were cancelled and 15 failed. The 15 failures:

| Cause                                                           | Runs  |
| --------------------------------------------------------------- | ----- |
| A new or changed test that was itself wrong on Linux or Node 24 | 7     |
| Lint or format                                                  | 3     |
| Type check, both on one commit                                  | 2     |
| **Nothing was broken (a flake)**                                | **2** |
| A test that caught a real mistake                               | 1     |

So 2 of 729 runs failed for no good reason. None of the 15 caught a bug in the product.

The flakes, each fixed:

- **The rotated push token.** The fake phone could announce its first token after the rotation. With that event held back 80 ms, two tests failed every time before the fix, and all nine pass after it.
- **The dev server's port.** Another process could take the port between the test's pick and the server's start. Wrangler now picks it.
- **The 101 pushes.** They ran past a 2 s limit on a busy Mac, twice, only in local runs. The limit is now 10 s, and the wait still ends when they arrive.

## Good tests

Small models read 480 failed local test runs from 154 agent sessions of the same 30 days and named each cause. These labels are an estimate.

| Cause                                                | Runs  |
| ---------------------------------------------------- | ----- |
| Someone broke the code on purpose, to check the test | 208   |
| Red before the fix or feature was written            | 180   |
| Unclear                                              | 58    |
| Flake or a busy machine                              | 20    |
| The test was out of date                             | 11    |
| **Caught a mistake nobody meant to make**            | **3** |

All three catches, and the one in CI, are by the same test, `scripts/lib/repo-root.test.mjs`. The list of 676 tests that went red at least once against a bug, a missing behaviour or a deliberate break is in [good-tests.md](good-tests.md). Codex sessions are not in it.

## What went, and why

The other 1,392 tests were marked by small models in 15 batches: 1,297 keep, 69 trim, 26 delete. I read each trim and delete before acting on it and turned many down. A search for snapshot tests, tests with no assertion, and tests only for a removed feature found none. Earlier trims (phon#63, phon#163) had already taken that kind.

**Fourteen whole tests:**

| Test                                                  | Reason                                                  |
| ----------------------------------------------------- | ------------------------------------------------------- |
| `channel-messages`: an author the list does not name  | The layout test holds the same row                      |
| `channel-preview`: first name, then the text          | `channel-list.test.ts` holds the same line              |
| `notice-banner`: could not be loaded while connected  | "puts another notice under the connection one" holds it |
| `read-marker`: a message that has just arrived        | "sends a newer message" takes the same path             |
| `slow-network`: a list that never loaded              | Another test in the router suite shows the same error   |
| `gifs`: 502 when KLIPY fails                          | The remaining 502 tests hold it                         |
| `release-config`: bundle ID and package name          | Repeats a fixed value                                   |
| `theme`: wallpaper and gradient off                   | Repeats a fixed value                                   |
| `theme`: fails text below 4.5:1                       | Tests the test's own helper                             |
| `network`: two tests of path stubs                    | Test the test's own helper                              |
| `with-env`: project folder from `package.json`        | The env file test holds it                              |
| `with-env`: `dev:app` arguments, and the package list | Repeat fixed values                                     |

**Twenty-four table rows** that take a path another row takes: 14 failed reads in the device ownership matrix that leave the same state as their twin, 2 image types, and 8 single rows in `live-messages`, `history`, `check-private-terms`, `check-release-tag`, `gate`, `scratch-tree` (2) and `smoke-check`.

**Twelve rows became three tests:** nine @mention rows in the composer are two tests, and three push methods that answer 405 are one.

**Four new rows** fail when CI leaves out part of a package's tests or a shard.

**Two tests got stronger.** One in `registry-load` passed on `undefined`. One in `read-marker` now compares with the photo list's real ID.

**Proof that the cuts lost nothing:** 13 deliberate breaks behind the removed duplicates, and the remaining tests caught 12. The one they missed, a bad KLIPY status that is ignored, is missed by `main`'s tests too.

The under-13, sign-in, session, permission and migration tests are all still there. The eval task that asks for green tests still works: each of its three planted bugs turns `pnpm test:unit` red. Full eval sessions were not run.
