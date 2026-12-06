import { today } from '../storage'

function shift(iso: string, days: number): string {
  const [y, m, d] = iso.split('-').map(Number)
  const dt = new Date(y, m - 1, d + days)
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`
}

export default function DateNav({ date, onChange }: { date: string; onChange: (d: string) => void }) {
  const isToday = date === today()
  return (
    <div className="date-nav">
      <button onClick={() => onChange(shift(date, -1))} aria-label="前の日">‹</button>
      <input type="date" value={date} max={today()} onChange={(e) => e.target.value && onChange(e.target.value)} />
      <button onClick={() => onChange(shift(date, 1))} disabled={isToday} aria-label="次の日">›</button>
    </div>
  )
}
