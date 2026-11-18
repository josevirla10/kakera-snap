/** Red outline around the area being recorded (click-through, hidden from the recording). */
export function RecordFrame() {
  return (
    <div style={{
      position: 'fixed', inset: 0, pointerEvents: 'none',
      border: '3px dashed rgba(239, 68, 68, 0.9)', borderRadius: 2,
    }} />
  )
}
