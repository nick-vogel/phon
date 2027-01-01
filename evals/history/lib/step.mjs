// Runs a step of one run in a thread of its own: making the run's tree, or grading what the session
// left. Both wait for other programs, a grader for minutes. In the runner's own thread that would stop
// it from reading the other sessions, and Claude Code gives up on output that nobody reads: a session
// of 2026-12-31 lost the end of its stream that way.
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads'
import { commitAll, copyTemplate, sh } from './run.mjs'
import { readTranscript } from './transcript.mjs'

const steps = {
  /** Makes the run's tree and answers the commit the session starts from. */
  async prepare(task, { template, tree }) {
    copyTemplate(template, tree)
    if (task.setup) commitAll(tree, (await task.setup({ tree })) ?? 'The start of the task')
    const start = sh('git', ['rev-parse', 'HEAD'], { cwd: tree })
    await task.leaveUncommitted?.({ tree })
    return start
  },
  grade: (task, { stream, tree, start }) => task.grade({ ...readTranscript(stream), tree, start }),
}

/** Answers what the step does, for the task in `taskDir`. */
export function inThread(step, taskDir, input) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { step, taskDir, input } })
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => reject(new Error(`${step} of ${taskDir} answered nothing`)))
  })
}

if (!isMainThread && workerData?.step) {
  const { step, taskDir, input } = workerData
  const task = await import(pathToFileURL(join(taskDir, 'grade.mjs')).href)
  parentPort.postMessage(await steps[step](task, input))
}
