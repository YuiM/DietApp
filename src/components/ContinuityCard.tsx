import type { Continuity, DayCell } from '../continuity'

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']
const stateLabel: Record<DayCell['state'], string> = { on: '記録あり', rest: 'お休みの日', off: '記録なし', future: '', before: '' }
const month = (iso: string) => Number(iso.slice(5, 7))
const day = (iso: string) => Number(iso.slice(8, 10))

/** 続き具合（D-024）。記録した日が1本の帯でつながる。数字は本人に見せるだけで、外へは送らない */
export default function ContinuityCard({ data }: { data: Continuity }) {
  const { recent, previous, current, longest, returns, bridged, weakDays, weeks } = data
  const cells = weeks.flat()
  const hasRest = cells.some((c) => c.state === 'rest')

  return (
    <section className="card continuity" data-testid="continuity">
      <h2>続き具合</h2>
      {recent.days > 0 ? (
        <p className="continuity-lead">
          {recent.of < 30 ? `はじめてから${recent.of}日` : 'この30日'}のうち <strong>{recent.days}日</strong> 記録しました
          {previous !== null && <span className="muted">その前の30日は {previous}日でした</span>}
        </p>
      ) : (
        <p className="continuity-lead">これまでに <strong>{data.total}日</strong> 記録しています。今日の記録から、また帯が伸びます</p>
      )}

      <table className="ribbon">
        <caption className="sr-only">この5週間の記録</caption>
        <thead>
          <tr>{WEEKDAYS.map((w) => <th key={w} scope="col">{w}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((week) => (
            <tr key={week[0].date}>
              {week.map((c) => {
                // 月の変わり目と、いちばん初めの日に月を添える（12月と1月の「1」を取り違えないように）
                const showMonth = c === cells[0] || day(c.date) === 1
                return (
                  <td key={c.date}>
                    <span className={`ribbon-day ${c.state}${c.left ? ' left' : ''}${c.right ? ' right' : ''}${c.today ? ' today' : ''}`}>
                      {showMonth && <span className="ribbon-month">{month(c.date)}月</span>}
                      <span>{day(c.date)}</span>
                      {(c.today || stateLabel[c.state]) && (
                        <span className="sr-only">日 {c.today && '今日 '}{stateLabel[c.state]}</span>
                      )}
                    </span>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {hasRest && <p className="hint">点線は、お休みの日です。連続は切れません</p>}

      <ul className="review-list">
        <li>
          <span className="label">いちばん長い連続</span>
          <span>{longest}日{current === longest && '（いま）'}</span>
        </li>
        {returns > 0 && (
          <li>
            <span className="label">途切れても、また始めた</span>
            <span>{returns}回</span>
          </li>
        )}
        {bridged > 0 && (
          <li>
            <span className="label">お休みの日でつながった</span>
            <span>{bridged}回</span>
          </li>
        )}
      </ul>
      {weakDays && (
        <p className="continuity-weak">
          この4週間で、{weakDays.weekdays.map((w) => `${WEEKDAYS[w]}曜日`).join('と')}は{weakDays.missed}回{weakDays.weekdays.length > 1 && 'ずつ'}抜けています。体重をはかるだけでも、その日は記録になります
        </p>
      )}
    </section>
  )
}
