import { useEffect, useRef, useState } from 'react'
import { useSettingsStore } from '../store/settingsStore'
import { invoke } from '@tauri-apps/api/core'
import { useLanguage } from '../context/LanguageContext'
import { useEditorStore } from '../store/editorStore'
import type { WindowInfo } from '../types'

interface WindowPickerModalProps {
  onClose: () => void
  /**
   * Record mode: lists minimized windows too and hands the pick back instead of
   * capturing it (the caller brings it to the front and records it).
   */
  onPick?: (win: WindowInfo) => void
}

export function WindowPickerModal({ onClose, onPick }: WindowPickerModalProps) {
  const { t } = useLanguage()
  const { addTab } = useEditorStore()
  const [windows, setWindows] = useState<WindowInfo[]>([])
  const [loading, setLoading] = useState(true)
  const [filter, setFilter] = useState('')
  const [capturing, setCapturing] = useState(false)
  const filterRef = useRef<HTMLInputElement>(null)

  const fetchWindows = async () => {
    setLoading(true)
    try {
      const list = await invoke<WindowInfo[]>('get_windows', { includeMinimized: !!onPick })
      setWindows(list)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchWindows()
    filterRef.current?.focus()
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const handleSelect = async (win: WindowInfo) => {
    if (capturing) return
    if (onPick) { onClose(); onPick(win); return }
    setCapturing(true)
    try {
      const dataUrl = await invoke<string>('capture_window_by_id', { id: win.id, cursor: useSettingsStore.getState().includeCursor })
      const img = await new Promise<HTMLImageElement>((resolve) => {
        const i = new window.Image()
        i.onload = () => resolve(i)
        i.src = dataUrl
      })
      addTab(
        { dataUrl, width: img.naturalWidth, height: img.naturalHeight, capturedAt: new Date() },
        'window',
      )
      onClose()
    } catch (err) {
      console.error('capture_window_by_id failed:', err)
      setCapturing(false)
    }
  }

  const filtered = windows.filter(
    (w) =>
      !filter ||
      w.title.toLowerCase().includes(filter.toLowerCase()) ||
      w.app_name.toLowerCase().includes(filter.toLowerCase()),
  )

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <span className="modal-title">{onPick ? t.recordWindowPickerTitle : t.windowPickerTitle}</span>
          <button className="modal-close" onClick={onClose}>×</button>
        </div>

        <div className="modal-search">
          <input
            ref={filterRef}
            className="modal-filter"
            placeholder={t.windowPickerFilter}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <button className="btn" onClick={fetchWindows} disabled={loading}>
            {t.windowPickerRefresh}
          </button>
        </div>

        <div className="modal-list">
          {loading ? (
            <div className="modal-empty">{t.windowPickerLoading}</div>
          ) : filtered.length === 0 ? (
            <div className="modal-empty">{t.windowPickerEmpty}</div>
          ) : (
            filtered.map((win) => (
              <button
                key={win.id}
                className="window-item"
                onClick={() => handleSelect(win)}
                disabled={capturing}
              >
                <span className="window-app">{win.app_name}</span>
                <span className="window-title">{win.title}</span>
                {win.minimized && <span className="window-minimized">{t.windowMinimized}</span>}
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
