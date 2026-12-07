// Type declarations for the CommonJS environment collector (issue #234), so the unit test can import it. Runtime impl in environmentSnapshot.cjs.

/** The adapter list of Electron's basic GPU info, reduced to what tells two machines apart. */
export function gpuDevices(info: unknown): { vendorId: number | string; deviceId: number | string; driverVersion: string; active: boolean }[]

/** What the main process knows of the machine; every field is its value or `{ error }`. */
export function collectEnvironment(parts: {
  app: any
  screen: any
  powerMonitor: any
  os: any
  env: Record<string, string | undefined>
  proc: { versions: Record<string, string> }
}): Promise<Record<string, unknown>>
