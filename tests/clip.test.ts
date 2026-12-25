import { expect, test } from 'claude-code/testing'

import { findUserCommand } from '../hooks/find'

const ASK = '次を実行してください。\n\n```\n! node scripts/deploy.js --apply\n```\n'

test('「! 」で始まる最初のコードブロックを拾う', () => {
  expect(findUserCommand(ASK)).toBe('! node scripts/deploy.js --apply')
  expect(findUserCommand('```bash\n! ls\n```\n```\n! pwd\n```')).toBe('! ls')
})

test('対象外のブロックは拾わない', () => {
  expect(findUserCommand('```\nnode a.js\n```')).toBe('')
  expect(findUserCommand('```diff\n! 【Codex 待ち…】\n```')).toBe('')
  expect(findUserCommand('```\n! 【待ち】\n```')).toBe('')
  expect(findUserCommand('本文に ! ls と書いただけ')).toBe('')
})

test('「! 」のブロックが無いときは、スラッシュコマンドのブロックを拾う', () => {
  expect(findUserCommand('次を打ってください。\n\n```\n/rename 🌐 my-laptop-project-23\n```\n')).toBe(
    '/rename 🌐 my-laptop-project-23',
  )
  expect(findUserCommand('```\n/remote-control\n```')).toBe('/remote-control')
  // 両方あるときは「! 」が先（並び順によらない）
  expect(findUserCommand('```\n/rename x\n```\n```\n! node a.js\n```')).toBe('! node a.js')
})

test('パスや複数行のブロックはスラッシュコマンドとして拾わない', () => {
  expect(findUserCommand('```\n/Users/me/.claude/scripts/tool.js\n```')).toBe('')
  expect(findUserCommand('```\n/tmp/x\n```')).toBe('')
  expect(findUserCommand('```\n/rename a\n/color\n```')).toBe('')
  expect(findUserCommand('```diff\n/rename a\n```')).toBe('')
  expect(findUserCommand('本文に /rename a と書いただけ')).toBe('')
})

test('「! 」の直後がスラッシュコマンドなら「! 」を外してスラッシュコマンドとして拾う', () => {
  // 実発生 2026-10-29: 主担当が「! /doctor」と書き、シェルで /doctor を探しに行った
  expect(findUserCommand('```\n! /doctor\n```')).toBe('/doctor')
  expect(findUserCommand('```\n! /rename 🌐 x\n```')).toBe('/rename 🌐 x')
  // パスはシェルのコマンドのまま
  expect(findUserCommand('```\n! /usr/bin/foo\n```')).toBe('! /usr/bin/foo')
  // 本物の「! 」ブロックが先（並び順によらない）
  expect(findUserCommand('```\n! /doctor\n```\n```\n! node a.js\n```')).toBe('! node a.js')
  // 外すのは 1 行のときだけ（複数行はシェルのコマンドのまま）
  expect(findUserCommand('```\n! /doctor\n/color\n```')).toBe('! /doctor\n/color')
})

test('「! 」が付いた日本語の依頼文は拾わない', () => {
  // 実発生 2026-11-12: 新しい会話へ送る依頼文に「! 」を付け、シェルの実行として入力欄に置かれた
  expect(
    findUserCommand('```\n! Codex 助言の残りの確認（docs/pending-tasks.md の「残り」）をお願いします\n```'),
  ).toBe('')
  // 実発生 2026-10-16: 英字のコマンド名のように始まり、文が続く依頼文（Bash モードで command not found になった）
  expect(
    findUserCommand(
      '```\n! skill3-transcription-auditor を「役割: B」で 1 回だけ呼んで、/Users/x/資料フォルダ/034c.tex の番号と問題文を軽く確認してください。修正はしないでください。kantoku-pane の表示確認が目的です。\n```',
    ),
  ).toBe('')
  expect(findUserCommand('```\n! 残りの確認を続けてください。\n```')).toBe('')
  expect(findUserCommand('```\n! 番人のフックの作成を引き継ぎます\n```')).toBe('')
  // 依頼文のブロックは飛ばし、後ろにある本物のコマンドを拾う
  expect(findUserCommand('```\n! 残りの確認をお願いします\n```\n```\n! node a.js\n```')).toBe('! node a.js')
  // 日本語のパス・引数を含むコマンドは拾う
  expect(findUserCommand('```\n! node 資料フォルダ/scripts/deploy_userlevel.js --check\n```')).toBe(
    '! node 資料フォルダ/scripts/deploy_userlevel.js --check',
  )
  expect(findUserCommand('```\n! git -C 資料フォルダ commit -m "記録をお願いします"\n```')).toBe(
    '! git -C 資料フォルダ commit -m "記録をお願いします"',
  )
  // 日本語を含むパスで始まるコマンドも拾う（過去 60 日の会話記録に 3 種類あった）
  expect(findUserCommand('```\n! /Users/me/資料フォルダ/scripts/render_skill1_jobs pp41\n```')).toBe(
    '! /Users/me/資料フォルダ/scripts/render_skill1_jobs pp41',
  )
  expect(findUserCommand('```\n! 資料フォルダ/scripts/render_skill1_jobs pp41\n```')).toBe(
    '! 資料フォルダ/scripts/render_skill1_jobs pp41',
  )
})

test('同じコマンドが続いたら、入力欄には毎回置き、クリップボードは上書きしない', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []
  const notices: string[] = []

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', ($, e) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', ($, e) => {
    filled.push(`${e.mode}:${e.text}`)

    return { isFilled: true }
  })
  on('ui.toast', ($, e) => {
    notices.push(e.text)

    return { value: undefined }
  })

  const turn = { durationMs: 1, isAborted: false, reason: 'answer' } as const

  await $.turn.complete({ ...turn, answer: ASK, turnId: 't1' })
  await $.turn.complete({ ...turn, answer: ASK, turnId: 't2' })

  expect(copied).toEqual(['! node scripts/deploy.js --apply'])
  expect(filled).toEqual(['replace:! node scripts/deploy.js --apply', 'replace:! node scripts/deploy.js --apply'])
  expect(notices).toEqual([
    '⌨️ 実行するコマンドを入力欄に置きました（Enter で実行）: ! node scripts/deploy.js --apply',
    '⌨️ 実行するコマンドを入力欄に置きました（Enter で実行）: ! node scripts/deploy.js --apply',
  ])
})

test('同じコマンドの 2 回目で入力欄に書きかけがあれば、何も上書きせず知らせもしない', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []
  const notices: string[] = []
  let box = ''

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', ($, e) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })
  on('prompt.read', () => ({ value: { text: box, cursor: 0 } }))
  on('prompt.fill', ($, e) => {
    filled.push(e.text)

    return { isFilled: true }
  })
  on('ui.toast', ($, e) => {
    notices.push(e.text)

    return { value: undefined }
  })

  const turn = { durationMs: 1, isAborted: false, reason: 'answer' } as const

  await $.turn.complete({ ...turn, answer: ASK, turnId: 't1' })
  box = '書きかけ'
  await $.turn.complete({ ...turn, answer: ASK, turnId: 't2' })

  expect(copied.length).toBe(1)
  expect(filled.length).toBe(1)
  expect(notices.length).toBe(1)
})

test('入力欄に書きかけの文があるときは上書きせず、クリップボードの知らせにする', async ($, on) => {
  const filled: string[] = []
  const notices: string[] = []

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', () => ({ value: { isCopied: true } }))
  on('prompt.read', () => ({ value: { text: '書きかけ', cursor: 4 } }))
  on('prompt.fill', ($, e) => {
    filled.push(e.text)

    return { isFilled: true }
  })
  on('ui.toast', ($, e) => {
    notices.push(e.text)

    return { value: undefined }
  })

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })

  expect(filled).toEqual([])
  expect(notices).toEqual([
    '📋 実行するコマンドをクリップボードへ入れました（Cmd+V → Enter）: ! node scripts/deploy.js --apply',
  ])
})

test('入力欄が受け取らなかった（ダイアログ中など）ときもクリップボードの知らせにする', async ($, on) => {
  const notices: string[] = []

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', () => ({ value: { isCopied: true } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', () => ({ isFilled: false, refusal: 'dialog' as const }))
  on('ui.toast', ($, e) => {
    notices.push(e.text)

    return { value: undefined }
  })

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })

  expect(notices).toEqual([
    '📋 実行するコマンドをクリップボードへ入れました（Cmd+V → Enter）: ! node scripts/deploy.js --apply',
  ])
})

// ---- ターンの途中の返答にだけブロックがある（Stop フックの差し戻しでターンが続いたとき） ----

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function stageStep(on: any, answer: string, copied: string[], filled: string[], notices?: string[]) {
  on('turn.step', async function* (_$: unknown, e: { turnId: string; index: number }) {
    return { turnId: e.turnId, index: e.index, answer, toolUses: [] }
  })
  on('turn.complete', ($: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('ui.copy', ($: unknown, e: { text: string }) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', ($: unknown, e: { text: string }) => {
    filled.push(e.text)

    return { isFilled: true }
  })
  on('ui.toast', ($: unknown, e: { text: string }) => {
    notices?.push(e.text)

    return { value: undefined }
  })
}

async function step($: Parameters<Parameters<typeof test>[1]>[0], turnId: string, index: number): Promise<void> {
  const stream = $.turn.step({ turnId, index, model: 'm', messageCount: 10 })

  for await (const _chunk of stream) {
    // チャンクは使わない
  }
}

test('最後の返答にブロックが無くても、同じターンの途中の返答にあれば置く', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []

  stageStep(on, ASK, copied, filled)

  await step($, 't1', 0)
  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: '別に打つ必要はありません。', turnId: 't1' })

  expect(copied).toEqual([PLACED])
  expect(filled).toEqual([PLACED])
})

test('途中の返答のブロックは別のターンには持ち越さない', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []

  stageStep(on, ASK, copied, filled)

  await step($, 't1', 0)
  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: '完了しました。', turnId: 't2' })

  expect(copied).toEqual([])
  expect(filled).toEqual([])
})

test('最後の返答にブロックがあれば、途中の返答より最後を優先する', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []

  stageStep(on, ASK, copied, filled)

  await step($, 't1', 0)
  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: '```\n! ls\n```', turnId: 't1' })

  expect(copied).toEqual(['! ls'])
  expect(filled).toEqual(['! ls'])
})

test('同じターンで AskUserQuestion が開く前にクリップボードへ入れ、完了時に二重コピーしない', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []
  const notices: string[] = []

  stageStep(on, ASK, copied, filled, notices)
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('tool.call', { tool: 'AskUserQuestion' }, () => ({ result: { content: '回答しました', isError: false } }))

  await $.turn.start({ text: '配備して', turnId: 't1' })
  await step($, 't1', 0)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] })

  expect(copied).toEqual([PLACED])
  expect(filled).toEqual([])
  expect(notices).toEqual([
    '📋 実行するコマンドをクリップボードへ入れました（Cmd+V → Enter）: ! node scripts/deploy.js --apply',
  ])

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: '確認ありがとうございます。', turnId: 't1' })

  expect(copied).toEqual([PLACED])
  expect(filled).toEqual([PLACED])
})

test('別ターンやサブエージェントの AskUserQuestion ではコピーしない', async ($, on) => {
  const copied: string[] = []
  const filled: string[] = []

  stageStep(on, ASK, copied, filled)
  on('turn.start', ($, e) => ({ turnId: e.turnId }))
  on('tool.call', { tool: 'AskUserQuestion' }, () => ({ result: { content: 'ok', isError: false } }))

  await $.turn.start({ text: '1つ目', turnId: 't1' })
  await step($, 't1', 0)
  await $.tool.call({ tool: 'AskUserQuestion', questions: [], agentId: 'sub-1' })
  await $.turn.start({ text: '2つ目', turnId: 't2' })
  await $.tool.call({ tool: 'AskUserQuestion', questions: [] })

  expect(copied).toEqual([])
  expect(filled).toEqual([])
})

test('コマンドが無い返答とサブエージェントの返答ではコピーしない', async ($, on) => {
  const copied: string[] = []

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', ($, e) => {
    copied.push(e.text)

    return { value: { isCopied: true } }
  })

  const turn = { durationMs: 1, isAborted: false, reason: 'answer' } as const

  await $.turn.complete({ ...turn, answer: '完了しました。', turnId: 't1' })
  await $.turn.complete({ ...turn, answer: ASK, turnId: 't2', agentId: 'agent-1' })

  expect(copied).toEqual([])
})

test('コピーも入力欄も使えないときは知らせない', async ($, on) => {
  const notices: string[] = []

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', () => ({ value: { isCopied: false, reason: 'no-surface' } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', () => ({ isFilled: false, refusal: 'no_composer' as const }))
  on('ui.toast', ($, e) => {
    notices.push(e.text)

    return { value: undefined }
  })

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })

  expect(notices).toEqual([])
})

// ---- 置いたコマンドを Enter で実行する ----

const PLACED = '! node scripts/deploy.js --apply'

type Seen = { copied?: string[]; box?: () => string; contexts?: (readonly string[] | undefined)[]; result?: object }

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function stageRun(on: any, ran: string[], sent: string[], filled = true, seen: Seen = {}) {
  on('turn.complete', ($: unknown, e: { answer: string }) => ({ text: e.answer }))
  on('ui.copy', ($: unknown, e: { text: string }) => {
    seen.copied?.push(e.text)

    return { value: { isCopied: true } }
  })
  on('prompt.read', () => ({ value: { text: seen.box?.() ?? '', cursor: 0 } }))
  on('prompt.fill', () => (filled ? { isFilled: true } : { isFilled: false, refusal: 'dialog' }))
  on('ui.toast', () => ({ value: undefined }))
  on('env.get', () => ({ value: '/bin/zsh' }))
  on('session.cwd', () => ({ value: '/work' }))
  on('clock.now', () => ({ value: 1000 }))
  on('process.run', ($: unknown, e: { argv: string[] }) => {
    ran.push(e.argv.join(' '))

    return {
      value: { exitCode: 0, stdout: 'applied=7\n', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, ...seen.result },
    }
  })
  on('prompt.submit', ($: unknown, e: { text: string; context?: readonly string[] }) => {
    sent.push(e.text)
    seen.contexts?.push(e.context)

    return { text: e.text }
  })
}

const rows = (n: number, name = 'row') => Array.from({ length: n }, (_, i) => `${name}${i + 1}.`).join('\n')

// 置いたコマンドを Enter で実行し、画面に出る文と、モデルだけに渡る文を返す
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function runOnce($: any, on: any, result: object) {
  const sent: string[] = []
  const contexts: (readonly string[] | undefined)[] = []

  stageRun(on, [], sent, true, { contexts, result })
  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })
  await $.prompt.submit({ text: PLACED })

  return { shown: sent[0] ?? '', context: contexts[0] ?? [] }
}

const HEAD = '[MOD clip-command] ran: $ node scripts/deploy.js --apply\nexit '

test('成功して出力が長いときは、画面には行数と末尾 4 行だけを出し、全文はモデルだけに渡す', async ($, on) => {
  const { shown, context } = await runOnce($, on, { stdout: `${rows(230)}\n`, stderr: 'warn1.\n' })

  expect(shown).toBe(
    `${HEAD}0 · 0s · cwd /work\noutput: stdout 230 lines, stderr 1 lines (full text attached for the model only)\n` +
      '```last 4 lines of stdout\nrow227.\nrow228.\nrow229.\nrow230.\n```',
  )
  // 印で始まる全文が 1 つだけ付く（印は、利用者の発言と数えるフックが見分けるのに使う）
  expect(context.length).toBe(1)
  expect(context[0]).toStartWith(`${HEAD}0 · 0s · cwd /work\n`)
  expect(context[0]).toContain(rows(230))
  expect(context[0]).toContain('warn1.')
})

test('失敗して出力が長いときは、stderr の末尾 8 行を画面に残す', async ($, on) => {
  const { shown, context } = await runOnce($, on, { exitCode: 1, stdout: rows(20), stderr: rows(20, 'err') })

  expect(shown).toStartWith(`${HEAD}1 · `)
  expect(shown).toContain(`\`\`\`last 8 lines of stderr\n${rows(20, 'err').split('\n').slice(-8).join('\n')}\n\`\`\``)
  expect(shown).not.toContain('err12.')
  expect(shown).not.toContain('row')
  expect(context[0]).toContain('err1.')
  expect(context[0]).toContain('row1.')
})

test('失敗して stderr が空なら、stdout の末尾を画面に残す', async ($, on) => {
  const { shown } = await runOnce($, on, { exitCode: 1, stdout: rows(20) })

  expect(shown).toContain('last 8 lines of stdout\nrow13.')
})

test('合計 8 行・800 字までは全部を画面に出し、モデルだけの文は足さない', async ($, on) => {
  const { shown, context } = await runOnce($, on, { stdout: rows(5), stderr: rows(3, 'err') })

  expect(shown).toContain(`\`\`\`stdout\n${rows(5)}\n\`\`\``)
  expect(shown).toContain(`\`\`\`stderr\n${rows(3, 'err')}\n\`\`\``)
  expect(context.length).toBe(0)
})

test('合計 9 行なら短くする', async ($, on) => {
  const { shown, context } = await runOnce($, on, { stdout: rows(5), stderr: rows(4, 'err') })

  expect(shown).toContain('output: stdout 5 lines, stderr 4 lines')
  expect(context.length).toBe(1)
})

test('800 字は全部出す', async ($, on) => {
  const { shown, context } = await runOnce($, on, { stdout: 'x'.repeat(800) })

  expect(shown).toContain('x'.repeat(800))
  expect(context.length).toBe(0)
})

test('1 行でも 801 字なら短くし、画面には終わりの 800 字までを出す', async ($, on) => {
  const { shown, context } = await runOnce($, on, { stdout: `A${'x'.repeat(799)}Z` })

  expect(shown).not.toContain('A')
  expect(shown).toContain(`…${'x'.repeat(799)}Z`)
  expect(context[0]).toContain(`A${'x'.repeat(799)}Z`)
})

test('4 MiB で切れた印は画面の文にも入れる', async ($, on) => {
  const { shown } = await runOnce($, on, { stdout: rows(20), isStdoutTruncated: true })

  expect(shown).toContain('stdout 20 lines (truncated at 4 MiB), stderr 0 lines')
})

test('置いたコマンドそのものが Enter で来たら実行し、結果を送信文にする', async ($, on) => {
  const ran: string[] = []
  const sent: string[] = []

  stageRun(on, ran, sent)

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })
  await $.prompt.submit({ text: PLACED })

  expect(ran).toEqual(['/bin/zsh -lc node scripts/deploy.js --apply'])
  expect(sent.length).toBe(1)
  expect(sent[0]).toStartWith('[MOD clip-command] ran: $ node scripts/deploy.js --apply\nexit 0 · 0s · cwd /work\n```stdout\napplied=7\n```')
})

test('同じ文の 2 回目・違う文・置いていないときは実行せず、そのまま通す', async ($, on) => {
  const ran: string[] = []
  const sent: string[] = []

  stageRun(on, ran, sent)

  // 置く前
  await $.prompt.submit({ text: PLACED })
  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })
  // 違う文
  await $.prompt.submit({ text: '! ls' })
  await $.prompt.submit({ text: 'ありがとう' })
  // 置いた文（実行）→ 同じ文の 2 回目（通す）
  await $.prompt.submit({ text: PLACED })
  await $.prompt.submit({ text: PLACED })

  expect(ran.length).toBe(1)
  expect(sent).toEqual([PLACED, '! ls', 'ありがとう', sent[3], PLACED])
  expect(sent[3]).toStartWith('[MOD clip-command] ran: ')
})

test('MOD が実行し終えた同じコマンドがまた来たら、置き直して 2 回目も実行できる', async ($, on) => {
  const ran: string[] = []
  const sent: string[] = []
  const copied: string[] = []

  stageRun(on, ran, sent, true, { copied })

  const turn = { durationMs: 1, isAborted: false, reason: 'answer' } as const

  await $.turn.complete({ ...turn, answer: ASK, turnId: 't1' })
  await $.prompt.submit({ text: PLACED })
  await $.turn.complete({ ...turn, answer: ASK, turnId: 't2' })
  await $.prompt.submit({ text: PLACED })

  expect(ran.length).toBe(2)
  // 実行済みなら次は新しい依頼なので、クリップボードにも入れ直す
  expect(copied).toEqual([PLACED, PLACED])
})

test('置いたコマンドが入力欄に残ったまま同じ返答が来ても、Enter で実行できる', async ($, on) => {
  const ran: string[] = []
  const sent: string[] = []
  let box = ''

  stageRun(on, ran, sent, true, { box: () => box })

  const turn = { durationMs: 1, isAborted: false, reason: 'answer' } as const

  await $.turn.complete({ ...turn, answer: ASK, turnId: 't1' })
  box = PLACED
  await $.turn.complete({ ...turn, answer: ASK, turnId: 't2' })
  await $.prompt.submit({ text: PLACED })

  expect(ran.length).toBe(1)
})

test('利用者以外の送信（別セッション・通知）は実行しない', async ($, on) => {
  const ran: string[] = []
  const sent: string[] = []

  stageRun(on, ran, sent)

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })
  await $.prompt.submit({ text: PLACED, origin: { kind: 'peer', sessionId: 's2' } as never })

  expect(ran).toEqual([])
  expect(sent).toEqual([PLACED])
})

test('シェルを起動できなかったときは文として通す', async ($, on) => {
  const sent: string[] = []
  const notices: string[] = []

  on('turn.complete', ($, e) => ({ text: e.answer }))
  on('ui.copy', () => ({ value: { isCopied: true } }))
  on('prompt.read', () => ({ value: { text: '', cursor: 0 } }))
  on('prompt.fill', () => ({ isFilled: true }))
  on('ui.toast', ($, e) => {
    notices.push(e.text)

    return { value: undefined }
  })
  on('env.get', () => ({ value: undefined }))
  on('session.cwd', () => ({ value: '/work' }))
  on('clock.now', () => ({ value: 1000 }))
  on('process.run', () => {
    throw new Error('spawn ENOENT')
  })
  on('prompt.submit', ($, e) => {
    sent.push(e.text)

    return { text: e.text }
  })

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })
  await $.prompt.submit({ text: PLACED })

  expect(sent).toEqual([PLACED])
  expect(notices[1]).toStartWith('⚠️ 実行できなかったので文として送ります')
})

test('クリップボードだけで置けなかったときは、Enter が来ても実行しない', async ($, on) => {
  const ran: string[] = []
  const sent: string[] = []

  stageRun(on, ran, sent, false)

  await $.turn.complete({ durationMs: 1, isAborted: false, reason: 'answer', answer: ASK, turnId: 't1' })
  await $.prompt.submit({ text: PLACED })

  expect(ran).toEqual([])
  expect(sent).toEqual([PLACED])
})
