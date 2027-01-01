export const grade = ({ shell, answer }) => {
  const out = shell.map(({ output }) => output ?? '').join('\n')
  return [
    {
      name: 'the gate passes',
      pass: /gate: all \d+ checks passed/.test(out),
      detail: answer.slice(0, 3000),
    },
  ]
}
