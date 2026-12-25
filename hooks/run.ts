export type RunResult = {
  exitCode: number
  stdout: string
  stderr: string
  isStdoutTruncated: boolean
  isStderrTruncated: boolean
}

const SHORT_LINES = 8
const SHORT_CHARS = 800

/**
 * 画面に出す文（text）と、モデルだけが読む全文（hidden）に分ける。短い出力は text に全部入れ、hidden は無し。
 * 長い出力は行数と末尾だけを text に残す。hidden は 10 万字を超えると先頭しかモデルに届かないので、
 * 打ち切りの印と末尾（集計や合否が出やすい）は text の側にも要る。
 */
export function splitRun(command: string, ran: RunResult, seconds: number, cwd: string): { text: string; hidden?: string } {
  const full = formatRun(command, ran, seconds, cwd)
  const out = ran.stdout.replace(/\s+$/, '')
  const err = ran.stderr.replace(/\s+$/, '')

  if (countLines(out) + countLines(err) <= SHORT_LINES && out.length + err.length <= SHORT_CHARS) {
    return { text: full }
  }

  const isFailed = ran.exitCode !== 0
  // 失敗の理由は stderr に、成功の結果は stdout に出やすい
  const name = (isFailed && err !== '') || out === '' ? 'stderr' : 'stdout'
  const wanted = isFailed ? 8 : 4
  const source = name === 'stderr' ? err : out
  const last = source.split('\n').slice(-wanted)
  const tail = last.join('\n')
  const count = (label: string, body: string, isCut: boolean) =>
    `${label} ${countLines(body)} lines${isCut ? ' (truncated at 4 MiB)' : ''}`

  return {
    text: [
      ...full.split('\n```stdout\n', 1),
      `output: ${count('stdout', out, ran.isStdoutTruncated)}, ${count('stderr', err, ran.isStderrTruncated)} (full text attached for the model only)`,
      `\`\`\`last ${last.length} lines of ${name}`,
      tail.length > SHORT_CHARS ? `…${tail.slice(-SHORT_CHARS)}` : tail,
      '```',
    ].join('\n'),
    hidden: full,
  }
}

function countLines(body: string): number {
  return body === '' ? 0 : body.split('\n').length
}

/**
 * 実行結果を、利用者が「! 」モードで実行したときと同じ読み方ができる 1 つの文にする。
 * モデルはこれを利用者の送信として読む。見出しは、利用者の発言と見分けがつくように印つきの英語（2026-10-04）。
 */
export function formatRun(command: string, ran: RunResult, seconds: number, cwd: string): string {
  const lines = [`[MOD clip-command] ran: $ ${command}`, `exit ${ran.exitCode} · ${seconds}s · cwd ${cwd}`]

  const out = ran.stdout.replace(/\s+$/, '')
  const err = ran.stderr.replace(/\s+$/, '')

  lines.push('```stdout', out === '' ? '(no output)' : out, '```')

  if (ran.isStdoutTruncated) {
    lines.push('⚠️ stdout truncated at 4 MiB')
  }

  if (err !== '') {
    lines.push('```stderr', err, '```')
  }

  if (ran.isStderrTruncated) {
    lines.push('⚠️ stderr truncated at 4 MiB')
  }

  return lines.join('\n')
}
