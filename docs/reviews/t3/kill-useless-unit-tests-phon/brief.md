# Cut the tests that hold nothing, fix the flaky ones, and make CI faster

It stands in for an issue. Nick asked on 2027-01-01 for a purge of slow, flaky and useless tests, with numbers from before and after.

## 1. What should change, and why?

- **Delete a test only with a proof**: it cannot fail, the types already prove it, it tests a framework or the test's own helper, it only checks that something removed is gone, it mirrors a fixed value with no branch behind it, or another test fails for every change that would fail it.
- **Trim a test** that costs more than its rule needs, with no case lost.
- **Fix the tests that failed with nothing broken** in CI or in local runs since 2026-12-02.
- **CI waits for the slowest job.** The router tests and the Worker's tests each get two runners, and the lint job takes the unit tests. The file that waits for the next rate-limit minute starts first.

## 2. How will we know it works?

- [ ] Each deleted test names its reason, and a duplicate names the test that stays.
- [ ] No test of the under-13 flow, sign-in, sessions, permissions, migrations or push notifications is deleted unless it cannot fail. A case may go from a table where it leaves the same state as another.
- [ ] Each flaky test fails under the condition that broke it before the fix, and passes after.
- [ ] CI runs every test that `pnpm gate --all` runs. A test fails when CI leaves out a part of a package's tests or a shard.
- [ ] The median CI wall time is lower than the 63 s of the 60 green pull request runs up to 2027-01-01.

## 3. What must stay true?

- The required check keeps its name, `Lint, type check and test`, and fails when any job does not succeed.
- `pnpm gate`, its skipping of suites and the local worker limits stay as they are.
- The eval tasks still work: each bug they plant still turns a test red, and the graders' own tests pass.
- No wait for a rate limit, and no wait that proves that nothing happens, gets shorter.

## 4. What is the risk?

Low for users: no app or server code changes. Medium for the project: a deleted test could have held a rule that no other test holds, and a wrong shard list would skip tests in silence.
