'use client'

import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ROLES, ROLE_LABELS, type Role } from '@/lib/auth/permissions'
import { inviteStaff, removeAssignment, setAssignmentActive } from './actions'

export type StaffRow = { id: string; name: string; email: string; role: string; branchId: string | null; active: boolean; isSelf: boolean }

export function StaffManager({
  rows,
  branches,
  canEdit,
}: {
  rows: StaffRow[]
  branches: { id: string; name: string }[]
  canEdit: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [form, setForm] = useState({ email: '', full_name: '', role: 'receptionist' as Role, branch_id: '' })

  const branchName = (id: string | null) => (id ? (branches.find((b) => b.id === id)?.name ?? 'Branch') : 'All branches')
  const headOfficeOnly = form.role === 'super_admin' || form.role === 'owner'

  function run(action: () => Promise<{ error?: string; message?: string }>) {
    setMessage(null)
    start(async () => {
      const result = await action()
      if (result.error) setMessage({ kind: 'error', text: result.error })
      else {
        setMessage({ kind: 'ok', text: result.message ?? 'Done.' })
        router.refresh()
      }
    })
  }

  return (
    <div className="adm-split">
      <div className="adm-table-wrap">
        {rows.length === 0 ? (
          <p className="adm-empty">No staff yet.</p>
        ) : (
          <table className="adm-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Role</th>
                <th>Branch</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>
                    <strong>{r.name || r.email || 'Unnamed'}</strong>
                    {r.name && r.email ? <div className="adm-muted">{r.email}</div> : null}
                  </td>
                  <td>{ROLE_LABELS[r.role as Role] ?? r.role}</td>
                  <td>{branchName(r.branchId)}</td>
                  <td>
                    <span className={`adm-badge ${r.active ? 'ok' : 'warn'}`}>{r.active ? 'Active' : 'Suspended'}</span>
                  </td>
                  <td>
                    {canEdit && !r.isSelf ? (
                      <div className="adm-actions" style={{ marginTop: 0 }}>
                        <button
                          type="button"
                          className="adm-link"
                          disabled={pending}
                          onClick={() => run(() => setAssignmentActive(r.id, !r.active))}
                        >
                          {r.active ? 'Suspend' : 'Restore'}
                        </button>
                        <button
                          type="button"
                          className="adm-link"
                          disabled={pending}
                          onClick={() => {
                            if (window.confirm('Remove this role?')) run(() => removeAssignment(r.id))
                          }}
                        >
                          Remove
                        </button>
                      </div>
                    ) : r.isSelf ? (
                      <span className="adm-muted">You</span>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {canEdit ? (
        <form
          className="adm-card adm-form"
          onSubmit={(e) => {
            e.preventDefault()
            run(async () => {
              const result = await inviteStaff({
                email: form.email,
                full_name: form.full_name,
                role: form.role,
                branch_id: headOfficeOnly ? null : form.branch_id || null,
              })
              if (!result.error) setForm((f) => ({ ...f, email: '', full_name: '' }))
              return result
            })
          }}
        >
          <div className="adm-card-head">
            <h2>Invite or assign</h2>
          </div>
          <label>
            Full name
            <input value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} required maxLength={120} />
          </label>
          <label>
            Email
            <input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            <small>They receive an email to set a password. Existing accounts are simply given the role.</small>
          </label>
          <label>
            Role
            <select className="adm-select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
              {ROLES.map((r) => (
                <option key={r} value={r}>
                  {ROLE_LABELS[r]}
                </option>
              ))}
            </select>
          </label>
          <label>
            Branch
            <select
              className="adm-select"
              value={headOfficeOnly ? '' : form.branch_id}
              disabled={headOfficeOnly}
              onChange={(e) => setForm({ ...form, branch_id: e.target.value })}
            >
              <option value="">All branches (head office)</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            {headOfficeOnly ? <small>This role always works across all branches.</small> : null}
          </label>
          {message ? <p className={`adm-message ${message.kind}`}>{message.text}</p> : null}
          <button className="adm-button" disabled={pending}>
            {pending ? 'Working…' : 'Send invitation'}
          </button>
        </form>
      ) : message ? (
        <p className={`adm-message ${message.kind}`}>{message.text}</p>
      ) : null}
    </div>
  )
}
