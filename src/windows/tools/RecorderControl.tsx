import { useEffect, useState } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { pick } from './toolLang'

const fmt = (ms: number) => {
  const s = Math.floor(ms / 1000)
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

/** Floating bar while recording: time, pause/resume, stop (save), discard. Hidden from the recording itself. */
export function RecorderControl() {
  const [elapsed, setElapsed] = useState(0)
  const [paused, setPaused] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [encoder, setEncoder] = useState<{ name: string; hardware: boolean; gpuCapture?: boolean; width?: number; height?: number; reduced?: boolean } | null>(null)
  const L = pick(
    { pause: 'Pause', resume: 'Resume', stop: 'Stop and save', discard: 'Discard', drag: 'Drag to move', encoder: 'Encoder', capture: 'Capture', gpuCap: 'graphics card (DXGI)', cpuCap: 'processor (GDI)', size: 'Resolution', reduced: 'reduced: the area exceeds what the encoder supports' },
    { pause: 'Pausar', resume: 'Continuar', stop: 'Detener y guardar', discard: 'Descartar', drag: 'Arrastrá para mover', encoder: 'Codificador', capture: 'Captura', gpuCap: 'placa de video (DXGI)', cpuCap: 'procesador (GDI)', size: 'Resolución', reduced: 'reducida: el área supera lo que soporta el codificador' },
  )

  useEffect(() => {
    const tick = () => invoke<{ elapsedMs: number; paused: boolean; encoder: { name: string; hardware: boolean; gpuCapture?: boolean; width?: number; height?: number; reduced?: boolean } | null } | null>('recording_status')
      .then((st) => { if (st) { setElapsed(st.elapsedMs); setPaused(st.paused); setEncoder(st.encoder) } })
      .catch(() => {})
    tick()
    const id = window.setInterval(tick, 250)
    return () => window.clearInterval(id)
  }, [])

  const stop = (discard: boolean) => {
    if (stopping) return
    setStopping(true)
    invoke('stop_recording', { discard }).catch(() => setStopping(false))
  }

  const btn: React.CSSProperties = {
    height: 30, minWidth: 30, padding: '0 10px', border: 'none', borderRadius: 6, cursor: 'pointer',
    background: 'rgba(255,255,255,0.08)', color: '#fff', font: '600 12px system-ui, sans-serif',
    display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, display: 'flex', alignItems: 'center', gap: 6, padding: '0 8px',
      background: 'rgba(20,20,26,0.95)', borderRadius: 10, border: '1px solid rgba(255,255,255,0.12)',
      font: '600 13px system-ui, sans-serif', color: '#fff', userSelect: 'none',
    }}>
      <div
        title={L.drag}
        onMouseDown={(e) => { if (e.button === 0) getCurrentWindow().startDragging().catch(() => {}) }}
        style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, cursor: 'move', height: '100%' }}
      >
        <span style={{
          width: 10, height: 10, borderRadius: '50%', background: paused ? '#eab308' : '#ef4444',
          animation: paused ? undefined : 'ks-blink 1s steps(2) infinite',
        }} />
        <span style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(elapsed)}</span>
        {encoder && (
          <span title={`${L.encoder}: ${encoder.name}
${L.capture}: ${encoder.gpuCapture ? L.gpuCap : L.cpuCap}`
            + (encoder.width ? `
${L.size}: ${encoder.width}×${encoder.height}${encoder.reduced ? ` (${L.reduced})` : ''}` : '')} style={{
            fontSize: 10, padding: '1px 5px', borderRadius: 4, letterSpacing: 0.5,
            background: encoder.hardware && encoder.gpuCapture ? 'rgba(34,197,94,0.25)'
              : encoder.hardware ? 'rgba(234,179,8,0.25)' : 'rgba(255,255,255,0.12)',
          }}>{encoder.hardware ? (encoder.gpuCapture ? 'GPU' : 'GPU+CPU') : 'CPU'}</span>
        )}
        {encoder?.reduced && (
          <span title={`${L.size}: ${encoder.width}×${encoder.height} (${L.reduced})`} style={{
            fontSize: 10, padding: '1px 5px', borderRadius: 4, background: 'rgba(234,179,8,0.25)',
          }}>↓{encoder.height}p</span>
        )}
      </div>
      <button style={btn} disabled={stopping} onClick={() => invoke('pause_recording', { paused: !paused }).then(() => setPaused(!paused)).catch(() => {})}>
        {paused ? `▶ ${L.resume}` : `❚❚ ${L.pause}`}
      </button>
      <button style={{ ...btn, background: '#ef4444' }} disabled={stopping} onClick={() => stop(false)} title={L.stop}>■</button>
      <button style={btn} disabled={stopping} onClick={() => stop(true)} title={L.discard}>✕</button>
      <style>{'@keyframes ks-blink { 50% { opacity: 0.25 } }'}</style>
    </div>
  )
}
