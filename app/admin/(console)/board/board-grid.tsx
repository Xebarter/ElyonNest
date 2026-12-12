'use client'

import Link from 'next/link'
import { useState, useTransition } from 'react'
import { moveToUnit } from '../reservations/actions'

export type BoardItem = { kind: 'res' | 'block'; id: string; label: string; status: string; start: number; span: number; clippedStart: boolean }
export type BoardRow = { unitId: string; code: string; typeId: string; typeName: string; outOfService: boolean; items: BoardItem[] }

export function BoardGrid({ days, rows, canMove }: { days: { label: string; weekday: string; today: boolean }[]; rows: BoardRow[]; canMove: boolean }) {
  const [dragging, setDragging] = useState<{ id: string; typeId: string } | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const [message, setMessage] = useState<{ error?: string; text?: string } | null>(null)
  const [pending, start] = useTransition()

  const typeIds = [...new Set(rows.map((r) => r.typeId))]

  return (
    <>
      {message ? <p className={`adm-message ${message.error ? 'error' : 'ok'}`}>{message.error ?? message.text}</p> : null}
      <div className="adm-board" aria-busy={pending}>
        <table>
          <thead>
            <tr>
              <th>Unit</th>
              {days.map((d, i) => (
                <th key={i} style={d.today ? { background: '#F8EEF0', color: '#671E29' } : undefined}>
                  <div>{d.weekday}</div>
                  <div>{d.label}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {typeIds.map((typeId) => (
              <TypeGroup
                key={typeId}
                rows={rows.filter((r) => r.typeId === typeId)}
                days={days}
                dragging={dragging}
                over={over}
                canMove={canMove}
                setDragging={setDragging}
                setOver={setOver}
                onDrop={(unitId) => {
                  if (!dragging) return
                  const id = dragging.id
                  setDragging(null)
                  setOver(null)
                  start(async () => {
                    const r = await moveToUnit(id, unitId)
                    setMessage('message' in r ? { text: r.message } : { error: r.error })
                  })
                }}
              />
            ))}
          </tbody>
        </table>
      </div>
      {canMove ? <p className="adm-help">Drag a booking onto another unit of the same apartment type to move the guest. Dates and prices do not change.</p> : null}
    </>
  )
}

function TypeGroup({
  rows,
  days,
  dragging,
  over,
  canMove,
  setDragging,
  setOver,
  onDrop,
}: {
  rows: BoardRow[]
  days: { label: string; weekday: string; today: boolean }[]
  dragging: { id: string; typeId: string } | null
  over: string | null
  canMove: boolean
  setDragging: (v: { id: string; typeId: string } | null) => void
  setOver: (v: string | null) => void
  onDrop: (unitId: string) => void
}) {
  return (
    <>
      <tr>
        <td colSpan={days.length + 1} className="adm-board-group">
          {rows[0]?.typeName}
        </td>
      </tr>
      {rows.map((row) => {
        const cells: React.ReactNode[] = []
        let col = 0
        const items = [...row.items].sort((a, b) => a.start - b.start)
        const droppable = !!dragging && dragging.typeId === row.typeId && !row.outOfService
        for (const item of items) {
          while (col < item.start) {
            cells.push(<td key={`e${col}`} className={droppable && over === row.unitId ? 'drop' : ''} />)
            col += 1
          }
          if (item.kind === 'res') {
            cells.push(
              <td key={item.id} colSpan={item.span}>
                <Link
                  href={`/admin/reservations/${item.id}`}
                  className={`adm-cell-res ${item.status === 'hold' ? 'hold' : item.status === 'checked_in' ? 'in' : ''}`}
                  draggable={canMove && ['hold', 'confirmed', 'checked_in'].includes(item.status)}
                  onDragStart={() => setDragging({ id: item.id, typeId: row.typeId })}
                  onDragEnd={() => {
                    setDragging(null)
                    setOver(null)
                  }}
                  title={item.label}
                >
                  {item.label}
                </Link>
              </td>,
            )
          } else {
            cells.push(
              <td key={`b${item.id}`} colSpan={item.span} className="adm-board-block" title={item.label}>
                {item.label || 'Blocked'}
              </td>,
            )
          }
          col += item.span
        }
        while (col < days.length) {
          cells.push(<td key={`e${col}`} className={droppable && over === row.unitId ? 'drop' : ''} />)
          col += 1
        }
        return (
          <tr
            key={row.unitId}
            onDragOver={(e) => {
              if (droppable) {
                e.preventDefault()
                setOver(row.unitId)
              }
            }}
            onDrop={(e) => {
              if (droppable) {
                e.preventDefault()
                onDrop(row.unitId)
              }
            }}
          >
            <td>
              {row.code}
              {row.outOfService ? <span className="adm-badge bad" style={{ marginLeft: 6 }}>Out</span> : null}
            </td>
            {cells}
          </tr>
        )
      })}
    </>
  )
}
