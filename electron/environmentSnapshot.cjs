// The machine SeqEditor runs on, as the main process sees it, for the environment block of an issue report (issue #234).
//
// A fault that shows on one PC and not on another is a question about the two PCs. This collects what separates them
// and what the renderer cannot read for itself: the graphics path (hardware or software compositing, the adapter and its
// driver), the displays (size, scale factor, refresh rate), a remote desktop session, the power source, the processor and
// the memory. Nothing here identifies a person: no user name, no paths, no process names.
//
// Everything is passed in, so the collector is tested with plain fakes (src/feedback/environmentSnapshotMain.test.ts) and
// every part answers on its own: one missing API gives that field an `error`, never a rejected snapshot.
const GPU_INFO_WAIT_MS = 1500

/** Runs `get`; a throw or a rejection becomes `{ error }` so that one missing API costs one field. */
async function field(get) {
  try {
    return await get()
  } catch (e) {
    return { error: String((e && e.message) || e).slice(0, 120) }
  }
}

/** The adapter list of `app.getGPUInfo('basic')` reduced to what tells two machines apart. */
function gpuDevices(info) {
  const list = (info && Array.isArray(info.gpuDevice) && info.gpuDevice) || []
  return list.map((d) => ({ vendorId: d.vendorId, deviceId: d.deviceId, driverVersion: d.driverVersion || '', active: !!d.active }))
}

async function collectEnvironment({ app, screen, powerMonitor, os, env, proc }) {
  const out = {}
  out.versions = { electron: proc.versions.electron, chrome: proc.versions.chrome, node: proc.versions.node }
  out.os = await field(() => `${os.type()} ${os.release()}, ${os.version ? os.version() : ''}, ${os.arch()}`.replace(/, ,/g, ','))
  out.cpu = await field(() => {
    const cpus = os.cpus()
    return `${(cpus[0] && cpus[0].model ? cpus[0].model : 'unknown').replace(/\s+/g, ' ').trim()}, ${cpus.length} logical processors`
  })
  out.memoryMB = await field(() => ({ total: Math.round(os.totalmem() / 1048576), free: Math.round(os.freemem() / 1048576) }))
  // A remote desktop shows as a session name like RDP-Tcp#3 and a client name; a local session is "Console".
  out.session = await field(() => ({ name: env.SESSIONNAME || '', client: env.CLIENTNAME ? 'set' : '' }))
  out.onBattery = await field(() => powerMonitor.isOnBatteryPower())
  out.displays = await field(() => {
    const primary = screen.getPrimaryDisplay()
    return screen.getAllDisplays().map((d) => ({
      width: d.size.width,
      height: d.size.height,
      scaleFactor: d.scaleFactor,
      refreshHz: d.displayFrequency,
      internal: !!d.internal,
      primary: d.id === primary.id,
    }))
  })
  out.graphics = await field(() => app.getGPUFeatureStatus())
  out.gpuDevices = await field(async () => {
    const info = await Promise.race([app.getGPUInfo('basic'), new Promise((_r, rej) => setTimeout(() => rej(new Error('no answer within ' + GPU_INFO_WAIT_MS + ' ms')), GPU_INFO_WAIT_MS))])
    return gpuDevices(info)
  })
  out.gpuSwitches = await field(() => ['disable-gpu', 'disable-gpu-compositing', 'disable-software-rasterizer', 'use-angle'].filter((s) => app.commandLine.hasSwitch(s)))
  // CPU use of each Chromium process of THIS app at the moment of the report (no names, no paths)
  out.appProcesses = await field(() => app.getAppMetrics().map((m) => ({ type: m.type, cpuPercent: Math.round(m.cpu.percentCPUUsage * 10) / 10, workingSetMB: Math.round(m.memory.workingSetSize / 1024) })))
  return out
}

module.exports = { collectEnvironment, gpuDevices }
