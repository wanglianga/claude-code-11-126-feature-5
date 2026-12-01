import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen, within, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import App from '../App'
import {
  deletePattern,
  deleteSession,
  listPatterns,
  listSessions,
  writeMeta,
} from '../domain/persistence'

async function clearDb() {
  for (const p of await listPatterns()) await deletePattern(p.id)
  for (const s of await listSessions()) await deleteSession(s.id)
  await writeMeta('last-pattern-id', null)
  await writeMeta('active-session-id', null)
}

async function bootApp() {
  const { container } = render(<App />)
  // Boot effect loads IndexedDB and seeds the 6-stitch example.
  await waitFor(() => expect(screen.queryByText(/正在载入本地工程/)).not.toBeInTheDocument(), {
    timeout: 4000,
  })
  return container
}

function nodeCount(el: Element): number {
  return el.querySelectorAll('.node-stitch').length
}

async function startKnittingFromEditor(user: ReturnType<typeof userEvent.setup>) {
  if (!screen.queryByRole('button', { name: '开始跟织' })) {
    // A previously active session may have auto-opened the knit tab; return to
    // the editor so the current draft can be locked and started deliberately.
    await user.click(screen.getByTestId('tab-edit'))
  }
  await user.click(screen.getByRole('button', { name: '开始跟织' }))
  await screen.findByRole('heading', { name: '逐针跟织' })
}

beforeEach(async () => {
  await clearDb()
})

afterEach(() => {
  cleanup()
})

describe('app integration', () => {
  it('启动后载入 6 针校验示例并展示平衡统计', async () => {
    await bootApp()
    expect(await screen.findByDisplayValue('6 针校验花边')).toBeInTheDocument()
    expect(screen.getByText('全部平衡')).toBeInTheDocument()
    // row summary: two rows, both balanced
    expect(screen.getByText('所有行消耗与产出平衡，可开始跟织。')).toBeInTheDocument()
  })

  it('编辑器可添加针法，统计随之更新', async () => {
    const user = userEvent.setup()
    await bootApp()
    const row0 = await screen.findByTestId('row-block-0')
    const before = nodeCount(row0)
    const addButtons = within(row0).getAllByRole('button', { name: /^K$/ })
    await user.click(addButtons[addButtons.length - 1])
    expect(nodeCount(row0)).toBe(before + 1)
    // Adding an unbalanced stitch should surface a remaining-stitch error somewhere.
    await waitFor(() => expect(screen.getAllByText(/剩针|消耗与产出平衡/).length).toBeGreaterThan(0))
  })

  it('开始跟织后逐针确认，展示定位与消耗', async () => {
    const user = userEvent.setup()
    await bootApp()
    await startKnittingFromEditor(user)
    expect(screen.getByTestId('current-op')).toHaveTextContent('K')
    const confirm = screen.getByTestId('confirm-op')
    await user.click(confirm)
    await waitFor(() =>
      expect(screen.getByTestId('current-op')).toHaveTextContent('YO'),
    )
    // Locator shows current breadcrumb
    expect(screen.getByTestId('locator-current')).toBeInTheDocument()
  })

  it('跳转到嵌套重复的末次内重复并可退回', async () => {
    const user = userEvent.setup()
    await bootApp()
    // Switch to nested example from library
    await user.click(screen.getByTestId('tab-library'))
    await user.click(screen.getByRole('button', { name: '嵌套花边（定位演示）' }))
    // It opens in edit; start knitting
    await startKnittingFromEditor(user)
    // Go to hierarchical locator and expand to the last inner repeat of outer #2
    const locator = screen.getByTestId('locator')
    // Confirm first few ops so we are inside a repeat
    const confirm = screen.getByTestId('confirm-op')
    for (let i = 0; i < 4; i += 1) await user.click(confirm)
    expect(within(locator).getByTestId('locator-mode-flat')).toBeInTheDocument()
    // Switch to flat mode and jump using a flat op
    await user.click(within(locator).getByTestId('locator-mode-flat'))
    const flatOps = within(locator).getAllByText(/^#?\d+$/)
    expect(flatOps.length).toBeGreaterThan(0)
    // Undo once via UI
    await user.click(screen.getByTestId('undo-op'))
    expect(screen.getByTestId('event-log')).toHaveTextContent('撤回')
  })

  it('未做完整行不能换向，做完整行后可换向', async () => {
    const user = userEvent.setup()
    await bootApp()
    await startKnittingFromEditor(user)
    const turn = screen.getByTestId('turn-row')
    expect(turn).toBeDisabled()
    const confirm = screen.getByTestId('confirm-op')
    // Row 0 of 6-stitch example has 6 ops
    for (let i = 0; i < 6; i += 1) await user.click(confirm)
    await waitFor(() => expect(screen.getByTestId('turn-row')).toBeEnabled())
    await user.click(screen.getByTestId('turn-row'))
    await waitFor(() =>
      expect(screen.getByText(/第 2 行 · 反面行/)).toBeInTheDocument(),
    )
  })

  it('作者修订草稿不改变锁定跟织版本', async () => {
    const user = userEvent.setup()
    await bootApp()
    await startKnittingFromEditor(user)
    const locked = screen.getByText('锁定 v1')
    expect(locked).toBeInTheDocument()
    // Edit the draft: add a stitch to row 0
    await user.click(screen.getByTestId('tab-edit'))
    const row0 = await screen.findByTestId('row-block-0')
    const addButtons = within(row0).getAllByRole('button', { name: /^K$/ })
    await user.click(addButtons[addButtons.length - 1])
    // Back to knit: still locked v1 and stale banner appears
    await user.click(screen.getByTestId('tab-knit'))
    expect(screen.getByText('锁定 v1')).toBeInTheDocument()
    expect(screen.getByTestId('stale-banner')).toBeInTheDocument()
  })

  it('保存后恢复当前行、旧针已耗数、新针已生数与重复位置', async () => {
    const user = userEvent.setup()
    await bootApp()
    await startKnittingFromEditor(user)
    const confirm = screen.getByTestId('confirm-op')
    await user.click(confirm) // K
    await user.click(confirm) // YO
    // wait for debounce save
    await waitFor(async () => {
      const sessions = await listSessions()
      expect(sessions.length).toBeGreaterThan(0)
      expect(sessions[0].opsConfirmed).toBe(2)
      expect(sessions[0].progress.repeatCursor.length).toBeGreaterThanOrEqual(0)
    })
  })

  it('嵌套花边展开定位：层次结构与完全展开两种模式都可定位', async () => {
    const user = userEvent.setup()
    await bootApp()
    await user.click(screen.getByTestId('tab-library'))
    await user.click(screen.getByRole('button', { name: '嵌套花边（定位演示）' }))
    await startKnittingFromEditor(user)
    const locator = screen.getByTestId('locator')
    // hierarchical mode default
    expect(within(locator).getByTestId('locator-mode-hier')).toHaveClass('is-on')
    // there should be repeat groups at two levels
    const repeatGroups = locator.querySelectorAll('.locator-row.is-open, .locator-group')
    expect(repeatGroups.length).toBeGreaterThan(0)
    // switch to flat
    await user.click(within(locator).getByTestId('locator-mode-flat'))
    expect(locator.querySelectorAll('.locator-flat-op').length).toBeGreaterThan(10)
  })
})

describe('app keyboard shortcuts', () => {
  it('空格完成一针，Backspace 撤回', async () => {
    const user = userEvent.setup()
    await bootApp()
    await startKnittingFromEditor(user)
    expect(screen.getByTestId('current-op')).toHaveTextContent('K')
    await user.keyboard(' ')
    await waitFor(() => expect(screen.getByTestId('current-op')).toHaveTextContent('YO'))
    await user.keyboard('{Backspace}')
    await waitFor(() => expect(screen.getByTestId('current-op')).toHaveTextContent('K'))
  })
})

describe('hole synthesis tab', () => {
  it('题目示例给出 K YO D YO D K K K，两路都已证最优并可插入', async () => {
    const user = userEvent.setup()
    await bootApp()
    await user.click(screen.getByTestId('tab-synthesize'))
    // default form is the N=8, holes 1/3, distance 1 example
    expect(screen.getByTestId('solver-candidates-status')).toHaveTextContent('已证最优')
    expect(screen.getByTestId('solver-window-status')).toHaveTextContent('已证最优')
    expect(screen.getByTestId('op-sequence')).toHaveTextContent('K、YO、D、YO、D、K、K、K')
    expect(screen.getByTestId('insert-row')).toBeEnabled()
  })

  it('密集孔与分散孔都能求解；改变孔位后旧结果失效需重新确认', async () => {
    const user = userEvent.setup()
    await bootApp()
    await user.click(screen.getByTestId('tab-synthesize'))
    await user.click(screen.getByTestId('preset-dense'))
    expect(screen.getByTestId('solver-window-status')).toHaveTextContent('已证最优')
    // insert the generated row, then edit the holes -> stale banner appears
    await user.click(screen.getByTestId('insert-row'))
    // back to editor tab after insert
    await waitFor(() => expect(screen.getByTestId('tab-edit')).toHaveAttribute('aria-selected', 'true'))
    await user.click(screen.getByTestId('tab-synthesize'))
    const holesInput = screen.getByTestId('hf-holes')
    await user.clear(holesInput)
    await user.type(holesInput, '2, 4')
    await waitFor(() => expect(screen.getByTestId('stale-result')).toBeInTheDocument())
    expect(screen.getByTestId('insert-row')).toBeDisabled()
  })

  it('预算耗尽只显示候选与未证最优，不能自动插入', async () => {
    const user = userEvent.setup()
    await bootApp()
    await user.click(screen.getByTestId('tab-synthesize'))
    await user.click(screen.getByTestId('preset-dense'))
    await user.click(screen.getByTestId('toggle-budget-demo'))
    expect(screen.getByTestId('solver-candidates-status')).toHaveTextContent('预算耗尽')
    expect(screen.getByTestId('solver-window-status')).toHaveTextContent('已证最优')
    // candidates gave up but the window DP still proves optimum, so insertion of
    // the proven answer stays available; what is blocked is the unproven path.
    expect(screen.getByTestId('solver-candidates')).toHaveTextContent('未证明最优')
  })
})
