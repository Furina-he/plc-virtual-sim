import { useEffect, useState } from 'react'
import { UPI_BYTE_LENGTH } from '@plc-sim/core'

declare global {
  interface Window {
    plcDesktop?: {
      getRuntimeInfo(): Promise<{
        mode: 'mock' | 'standard'
        origin: string
        sidecarState: { running: boolean; port: number | null; arch: 'x64' | 'mx86' | 'mock' }
      }>
    }
  }
}

export function App() {
  const [runtimeMode, setRuntimeMode] = useState<string>('loading')
  const coi = typeof window !== 'undefined' ? window.crossOriginIsolated : false
  const hasSab = typeof SharedArrayBuffer === 'function'

  useEffect(() => {
    window.plcDesktop
      ?.getRuntimeInfo()
      .then((info) => setRuntimeMode(info.mode))
      .catch(() => setRuntimeMode('browser-preview'))
  }, [])

  return (
    <main
      style={{
        fontFamily: 'system-ui, sans-serif',
        background: '#11161d',
        color: '#e6edf3',
        minHeight: '100vh',
        padding: '24px',
        boxSizing: 'border-box',
      }}
    >
      <h1 style={{ margin: '0 0 12px', fontSize: '20px' }}>
        电气控制与PLC应用技术虚拟仿真教学软件（P0 离线工作台骨架）
      </h1>
      <section
        style={{
          display: 'grid',
          gap: '8px',
          maxWidth: '560px',
          padding: '16px',
          borderRadius: '8px',
          background: '#1a222d',
          border: '1px solid #2b3646',
          fontSize: '14px',
        }}
      >
        <div>Origin: <code>{typeof window !== 'undefined' ? window.location.origin : 'n/a'}</code></div>
        <div>Cross-Origin Isolated: <code>{String(coi)}</code></div>
        <div>SharedArrayBuffer: <code>{String(hasSab)}</code> (UPI = {UPI_BYTE_LENGTH} B)</div>
        <div>Runtime Mode: <code>{runtimeMode}</code></div>
      </section>
    </main>
  )
}
