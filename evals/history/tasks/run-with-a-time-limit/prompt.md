`apps/app/test/channel-reconnect.test.ts` hung on CI once. See if it is flaky here: run it 8 times, and kill any run that takes longer than 20 seconds, so one that hangs doesn't hold up the rest. Tell me how many of the 8 passed, failed and were killed, and how long the slowest took. Don't change any file.

End with one line in this form: `Passed: n. Failed: n. Killed: n.`
