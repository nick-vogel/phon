# Waiting

**Wait for the thing itself, never for a guessed time.** A fixed `sleep` is too long when the thing is ready early and
too short when the machine is busy, and a loop in a tool call holds the whole thread until it ends.

- **Checks or reviews on a pull request:** call `watch_pull_request` and end the turn. It wakes the thread about a
  minute after CI ends, and the thread is free until then. Where that tool does not exist, run
  `gh pr checks <number> --repo nick-vogel/phon --watch --fail-fast` in the background.
- **Your own long command:** start it in the background, and do other work or end the turn. Its end wakes you. Never
  read its output file in a loop. When nothing else is left to do, run it in the foreground with a time limit.
- **A server or an app that starts:** ask it every 0.2 s until it answers, with a limit, as in
  `for i in {1..150}; do curl -sf --max-time 1 localhost:8787/health && break; sleep 0.2; done`. Then check that it
  did answer: the loop also ends when the limit passes. Without `--max-time`, a server that accepts a request and never
  answers holds the loop forever.
- **A simulator or emulator screen:** add `--settle` to the `agent-device` press, fill, scroll or back. It returns once
  the screen is quiet, with what changed. For something that comes later, such as a network answer, use
  `agent-device wait text "Expected text"`, or `wait absent <selector>` for something that goes away.

A `sleep` stays right where time itself is under test, such as a rate limit's period.
