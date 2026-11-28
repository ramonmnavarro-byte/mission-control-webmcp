import { describe, expect, it } from 'vitest'
import { createDemoStore, type DemoStore } from '@/lib/demo-store'
import { formatScheduledReport } from '@/lib/scheduled-report'
import { buildMissionControlTools } from '@/lib/webmcp'
import type { IncidentAction } from '@/lib/types'

// Bug-fix record: 4b034bafb3fe8754d6accb686be2a9ae66cd6cb1.
// This repo has no GitHub issues or pull requests, and the private history was
// not imported, so the guards in that commit are the fixes these properties lock.

const actions = ['start', 'contain', 'resolve', 'reset'] as const
const fromStatus: Record<string, IncidentAction[]> = {
  ready: [],
  active: ['start'],
  contained: ['start', 'contain'],
  resolved: ['start', 'contain', 'resolve'],
}
const nextStatus: Record<string, Partial<Record<IncidentAction, string>>> = {
  ready: { start: 'active', reset: 'ready' },
  active: { contain: 'contained', reset: 'ready' },
  contained: { resolve: 'resolved', reset: 'ready' },
  resolved: { reset: 'ready' },
}
const onlyFrom: Record<IncidentAction, string> = { start: 'ready', contain: 'active', resolve: 'contained', reset: 'ready' }
const safeWords = ['alpha', 'orbit', 'relay', 'lunar', 'quartz', 'zenith'] as const
const priorities = ['high', 'medium', 'low'] as const
const assignees = ['Orion', 'Vega', 'Nova'] as const

function mulberry32(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = Math.imul(state ^ (state >>> 15), 1 | state)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function reach(store: DemoStore, status: string) {
  for (const action of fromStatus[status]) store.advanceIncident({ action })
}

describe('properties for 4b034ba guards', () => {
  it('proves every incident state and action pair', () => {
    for (const status of Object.keys(fromStatus)) {
      for (const action of actions) {
        const store = createDemoStore()
        reach(store, status)
        const before = store.getSnapshot()
        const next = nextStatus[status][action]
        if (!next) {
          expect(() => store.advanceIncident({ action })).toThrow(new RegExp(onlyFrom[action], 'i'))
          expect(store.getSnapshot()).toBe(before)
        } else {
          const incident = store.advanceIncident({ action })
          expect(incident.status).toBe(next)
          expect(incident.audit.length).toBeLessThanOrEqual(8)
          expect(incident.audit[0].source).toBe('human')
        }
      }
    }
  })

  it('keeps the audit and scan history capped across random sequences', () => {
    const rand = mulberry32(0x4b034ba)
    for (let sample = 0; sample < 40; sample++) {
      const store = createDemoStore()
      let status = 'ready'
      const steps = 8 + Math.floor(rand() * 20)
      for (let step = 0; step < steps; step++) {
        const action = actions[Math.floor(rand() * actions.length)]
        const next = nextStatus[status][action]
        if (!next) {
          const before = store.getSnapshot()
          expect(() => store.advanceIncident({ action })).toThrow()
          expect(store.getSnapshot()).toBe(before)
        } else {
          const incident = store.advanceIncident({ action, source: rand() < 0.5 ? 'webmcp' : 'human' })
          expect(incident.status).toBe(next)
          expect(incident.audit.length).toBeLessThanOrEqual(8)
          expect(incident.audit.length).toBeGreaterThan(0)
          status = next
        }
      }
      const scans = Math.floor(rand() * 15)
      for (let i = 0; i < scans; i++) store.runSecurityScan()
      const shield = store.getSnapshot().shieldWall
      expect(shield.history.length).toBe(Math.min(3 + scans, 7))
      expect(shield.runNumber).toBe(4 + scans)
      expect(shield.history[0].id).toBe(scans === 0 ? 'scan-history-4' : `scan-history-${4 + scans}`)
    }
  })

  it('schedules the next scan exactly 24 hours later and keeps severity consistent', () => {
    for (let i = 0; i < 24; i++) {
      const now = new Date(Date.UTC(2024, i % 12, (i % 27) + 1, i, (i * 7) % 60, i))
      const scan = createDemoStore({ now: () => now }).runSecurityScan()
      expect(scan.lastRunAt).toBe(now.toISOString())
      expect(Date.parse(scan.nextRunAt) - Date.parse(scan.lastRunAt)).toBe(86_400_000)
      expect(scan.history[0]).toMatchObject({ score: 100, findings: 0 })
      expect(scan.checks.every((check) => check.status === 'pass' && check.severity === 'info')).toBe(true)
      const sum = Object.values(scan.severity).reduce((total, count) => total + count, 0)
      expect(sum).toBe(scan.checks.length)
    }
  })

  it('accepts plain fictional titles and rejects blocked, marked-up, and extra fields', () => {
    const rand = mulberry32(0xc0ffee)
    for (let i = 0; i < 30; i++) {
      const store = createDemoStore()
      const before = store.getSnapshot()
      const words = 1 + Math.floor(rand() * 3)
      let title = ''
      for (let word = 0; word < words; word++) title += `${word ? ' ' : ''}${safeWords[Math.floor(rand() * safeWords.length)]}`
      const priority = priorities[Math.floor(rand() * priorities.length)]
      const assignee = assignees[Math.floor(rand() * assignees.length)]
      const task = store.createTask({ title, priority, assignee })
      expect(store.getSnapshot().tasks).toHaveLength(before.tasks.length + 1)
      expect(store.getSnapshot().tasks[0]).toMatchObject({ id: task.id, title, priority, assignee, ephemeral: true })
      expect(before).not.toBe(store.getSnapshot())
      const ids = new Set(store.getSnapshot().tasks.map((item) => item.id))
      expect(ids.size).toBe(store.getSnapshot().tasks.length)

      const blocked = createDemoStore()
      const frozen = blocked.getSnapshot()
      expect(() => blocked.createTask({ title: `${title} production`, priority, assignee })).toThrow(/external workflows/i)
      expect(() => blocked.createTask({ title: `${title}<script>`, priority, assignee })).toThrow()
      expect(() => blocked.createTask({ title, priority, assignee, target: 'example.com' })).toThrow()
      expect(blocked.getSnapshot()).toBe(frozen)
    }
    expect(() => createDemoStore().createTask({ title: 'Publish tokenizer notes', priority: 'low', assignee: 'Vega' })).not.toThrow()
    expect(() => createDemoStore().createTask({ title: 'Brief the secretary desk', priority: 'low', assignee: 'Nova' })).not.toThrow()
    expect(() => createDemoStore().createTask({ title: 'Note the tokenized pass', priority: 'low', assignee: 'Vega' })).not.toThrow()
    expect(() => createDemoStore().createTask({ title: 'Rotate passwords nightly', priority: 'low', assignee: 'Orion' })).toThrow(/external workflows/i)
    expect(() => createDemoStore().createTask({ title: 'Rotate apikey material', priority: 'low', assignee: 'Orion' })).toThrow(/external workflows/i)
    expect(() => createDemoStore().createTask({ title: 'Draft the token plan', priority: 'low', assignee: 'Orion' })).toThrow(/external workflows/i)
  })

  it('isolates stores, freezes snapshots, and drops listeners after unsubscribe', () => {
    const first = createDemoStore()
    const second = createDemoStore()
    expect(first.getSnapshot()).toBe(second.getSnapshot())
    expect(first.getSnapshot()).toBe(first.getSnapshot())
    expect(() => { (first.getSnapshot().tasks[0] as { title: string }).title = 'mutated' }).toThrow(TypeError)
    expect(createDemoStore().getSnapshot().tasks[0].title).toBe('Inspect Lumen thermal trend')
    first.createTask({ title: 'Review lunar relay checklist', priority: 'high', assignee: 'Orion' })
    expect(second.getSnapshot().tasks).toHaveLength(3)
    expect(first.getSnapshot()).not.toBe(second.getSnapshot())
    let calls = 0
    const unsubscribe = first.subscribe(() => { calls += 1 })
    first.runSecurityScan()
    unsubscribe()
    first.runSecurityScan()
    expect(calls).toBe(1)
  })

  it('caps the mission brief and rejects scan targets', async () => {
    const store = createDemoStore()
    for (let i = 0; i < 30; i++) store.createTask({ title: `Orbit relay batch ${i} x`, priority: i % 2 === 0 ? 'high' : 'low', assignee: 'Nova' })
    const tools = Object.fromEntries(buildMissionControlTools(store).map((tool) => [tool.name, tool]))
    const brief = JSON.parse((await tools.get_mission_brief.execute({ priority: 'high' })).content[0].text) as { tasks: { priority: string; title: string }[] }
    expect(brief.tasks.length).toBeLessThanOrEqual(8)
    expect(brief.tasks.length).toBeGreaterThan(0)
    expect(brief.tasks.every((task) => task.priority === 'high')).toBe(true)
    expect(brief.tasks.some((task) => task.title === 'Archive synthetic telemetry batch')).toBe(false)
    const before = store.getSnapshot()
    for (const key of ['target', 'url', 'host', 'path']) {
      await expect(tools.run_demo_security_scan.execute({ [key]: 'example.com' })).rejects.toThrow()
    }
    expect(store.getSnapshot()).toBe(before)
    await expect(tools.advance_demo_incident.execute({ action: 'contain' })).rejects.toThrow(/active/i)
    expect(store.getSnapshot().incident.status).toBe('ready')
  })

  it('formats a report when scan history is empty', () => {
    const shield = createDemoStore().getSnapshot().shieldWall
    const report = formatScheduledReport({ ...shield, history: [] })
    expect(report.lastReport).toContain('score 0')
    expect(report.summary).toContain('0 actionable findings')
    expect(report.automation).toMatch(/no cron/i)
    const attention = formatScheduledReport({ ...shield, history: [{ id: 'scan-history-x', ranAt: shield.lastRunAt, score: 80, findings: 2 }] })
    expect(attention.status.startsWith('Attention')).toBe(true)
    expect(attention.lastReport).toContain('score 80')
  })
})
