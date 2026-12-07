// The environment block of an issue report (issue #234): what is named notable, what the sentence says, and that a missing main process costs one sentence.
import { describe, expect, it } from 'vitest'
import { collectEnvironment, gpuDevices } from '../../electron/environmentSnapshot.cjs'
import { buildIssueBody } from './feedback'
import { environmentNotes, formatEnvironment, type EnvironmentSnapshot } from './environmentSnapshot'

const page = (over: Partial<EnvironmentSnapshot['page']> = {}): EnvironmentSnapshot['page'] => ({
  pixelRatio: 1.75,
  innerSize: '2194x1234',
  screenSize: '3840x2160',
  processors: 16,
  deviceMemoryGB: 8,
  heapMB: 120,
  appRunningMin: 12.5,
  focused: true,
  idleFrames: { frames: 48, medianMs: 16.7, p95Ms: 17.2, maxMs: 20.1 },
  ...over,
})
const good = (): EnvironmentSnapshot => ({
  main: {
    graphics: { gpu_compositing: 'enabled', rasterization: 'enabled' },
    session: { name: 'Console', client: '' },
    onBattery: false,
    displays: [{ width: 3840, height: 2160, scaleFactor: 1.75, refreshHz: 60, internal: false, primary: true }],
  },
  page: page(),
})

describe('environmentNotes', () => {
  it('names nothing for an ordinary desktop', () => {
    expect(environmentNotes(good())).toEqual([])
  })
  it('names software compositing, a remote desktop, battery power, a slow or a second display and uneven frames', () => {
    const s = good()
    s.main = {
      graphics: { gpu_compositing: 'disabled_software', rasterization: 'disabled_software' },
      session: { name: 'RDP-Tcp#3', client: 'set' },
      onBattery: true,
      displays: [
        { width: 1920, height: 1080, scaleFactor: 1, refreshHz: 30, primary: true },
        { width: 3840, height: 2160, scaleFactor: 1.75, refreshHz: 60 },
      ],
    }
    s.page = page({ idleFrames: { frames: 20, medianMs: 33, p95Ms: 60, maxMs: 90 } })
    const text = environmentNotes(s).join(' | ')
    expect(text).toContain('gpu_compositing is "disabled_software"')
    expect(text).toContain('remote desktop session (RDP-Tcp#3)')
    expect(text).toContain('battery')
    expect(text).toContain('2 displays')
    expect(text).toContain('refreshes at 30 Hz')
    expect(text).toContain('different scale factors')
    expect(text).toContain('idle frames are uneven: p95 60 ms')
  })
  it('says so when the page received no frames', () => {
    expect(environmentNotes({ ...good(), page: page({ idleFrames: null }) }).join(' ')).toContain('no animation frames')
  })
})

describe('formatEnvironment', () => {
  it('puts a sentence outside the fold and the numbers inside', () => {
    const { summary, log } = formatEnvironment(good())
    expect(summary).toContain('nothing unusual')
    expect(summary).toContain('Idle frames: median 16.7 ms, p95 17.2 ms')
    expect(JSON.parse(log).page.pixelRatio).toBe(1.75)
  })
  it('costs one sentence when the main process gave nothing', () => {
    const { summary } = formatEnvironment({ main: null, page: page() })
    expect(summary).toContain('gave no machine information')
  })
})

describe('the blocks in a report', () => {
  it('rides in the report as folded blocks above the footer, only when given', () => {
    const body = buildIssueBody('text', {
      version: '2.17.18',
      machine: { summary: 'SUM-MACHINE', log: 'LOG-MACHINE' },
      drags: { summary: 'SUM-DRAGS', log: 'LOG-DRAGS' },
    })
    expect(body).toContain('**Machine** (automatic)')
    expect(body).toContain('SUM-MACHINE')
    expect(body).toContain('**Selection drags** (automatic)')
    expect(body.indexOf('LOG-DRAGS')).toBeLessThan(body.indexOf('SeqEditor 2.17.18'))
    expect(buildIssueBody('text', { version: '2.17.18' })).not.toContain('(automatic)')
  })
})

describe('the collector in the main process', () => {
  const fakes = () => ({
    app: {
      getGPUFeatureStatus: () => ({ gpu_compositing: 'enabled' }),
      getGPUInfo: async () => ({ gpuDevice: [{ vendorId: 4098, deviceId: 29772, driverVersion: '31.0.1', active: true, other: 'dropped' }] }),
      commandLine: { hasSwitch: (s: string) => s === 'disable-gpu' },
      getAppMetrics: () => [{ type: 'Browser', cpu: { percentCPUUsage: 1.234 }, memory: { workingSetSize: 204800 } }],
    },
    screen: {
      getPrimaryDisplay: () => ({ id: 1 }),
      getAllDisplays: () => [{ id: 1, size: { width: 3840, height: 2160 }, scaleFactor: 1.75, displayFrequency: 60, internal: false }],
    },
    powerMonitor: { isOnBatteryPower: () => false },
    os: { type: () => 'Windows_NT', release: () => '10.0.26300', version: () => 'Windows 11 Pro', arch: () => 'x64', cpus: () => [{ model: ' AMD  Ryzen 7 ' }, { model: 'x' }], totalmem: () => 64 * 1048576 * 1024, freemem: () => 32 * 1048576 * 1024 },
    env: { SESSIONNAME: 'Console', USERNAME: 'must-not-appear' },
    proc: { versions: { electron: '43.1.0', chrome: '150', node: '24.0.0' } },
  })
  it('reads the graphics path, the displays, the session and the memory, and nothing that names a person', async () => {
    const out = (await collectEnvironment(fakes())) as Record<string, any>
    expect(out.graphics.gpu_compositing).toBe('enabled')
    expect(out.gpuDevices).toEqual([{ vendorId: 4098, deviceId: 29772, driverVersion: '31.0.1', active: true }])
    expect(out.gpuSwitches).toEqual(['disable-gpu'])
    expect(out.displays[0]).toMatchObject({ width: 3840, scaleFactor: 1.75, refreshHz: 60, primary: true })
    expect(out.session).toEqual({ name: 'Console', client: '' })
    expect(out.memoryMB).toEqual({ total: 65536, free: 32768 })
    expect(out.cpu).toBe('AMD Ryzen 7, 2 logical processors')
    expect(out.appProcesses[0]).toEqual({ type: 'Browser', cpuPercent: 1.2, workingSetMB: 200 })
    expect(JSON.stringify(out)).not.toContain('must-not-appear')
  })
  it('gives one failing API one field with its error, never a rejected snapshot', async () => {
    const f = fakes()
    f.powerMonitor = { isOnBatteryPower: () => { throw new Error('no power monitor') } }
    f.app.getGPUInfo = async () => { throw new Error('no gpu info') }
    const out = (await collectEnvironment(f)) as Record<string, any>
    expect(out.onBattery).toEqual({ error: 'no power monitor' })
    expect(out.gpuDevices).toEqual({ error: 'no gpu info' })
    expect(out.graphics.gpu_compositing).toBe('enabled')
  })
  it('reduces an adapter list to what tells machines apart', () => {
    expect(gpuDevices(null)).toEqual([])
    expect(gpuDevices({ gpuDevice: [{ vendorId: 1, deviceId: 2 }] })).toEqual([{ vendorId: 1, deviceId: 2, driverVersion: '', active: false }])
  })
})
