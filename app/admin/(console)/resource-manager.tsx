'use client'

import { useMemo, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Field, Resource } from '@/lib/admin/resources'
import { deleteRecord, saveRecord, uploadPhoto } from './resource-actions'

export type RefOptions = Record<string, { value: string; label: string; branch_id: string | null }[]>
type Row = Record<string, unknown>
type Draft = Record<string, unknown>
type BranchChoice = { id: string; name: string; writable: boolean }

const KAMPALA_OFFSET_MS = 3 * 60 * 60 * 1000

function toLocalInput(value: unknown): string {
  if (typeof value !== 'string' || !value) return ''
  const t = new Date(value)
  if (Number.isNaN(t.getTime())) return ''
  return new Date(t.getTime() + KAMPALA_OFFSET_MS).toISOString().slice(0, 16)
}

function blankFor(field: Field): unknown {
  if (field.default !== undefined) return field.default
  if (field.type === 'boolean') return false
  if (field.type === 'number' || field.type === 'money') return field.nullable ? null : ''
  if (field.type === 'ref' || field.type === 'date' || field.type === 'datetime') return field.nullable ? null : ''
  if (field.type === 'select') return field.options?.[0]?.value ?? ''
  return ''
}

function draftFromRow(resource: Resource, row: Row | null, defaultBranch: string | null): Draft {
  const draft: Draft = {}
  for (const f of resource.fields) {
    const raw = row ? row[f.name] : blankFor(f)
    if (f.type === 'datetime') draft[f.name] = toLocalInput(raw)
    else if (f.type === 'time') draft[f.name] = typeof raw === 'string' ? raw.slice(0, 5) : (raw ?? '')
    else draft[f.name] = raw ?? (f.nullable ? null : '')
  }
  if (resource.branch === 'required' || resource.branch === 'optional') {
    draft.branch_id = row ? (row.branch_id ?? null) : defaultBranch
  }
  return draft
}

function formatMoney(value: unknown) {
  return typeof value === 'number' ? `UGX ${value.toLocaleString('en-UG')}` : '—'
}

export function ResourceManager({
  resource,
  rows,
  refs,
  branches,
  activeBranch,
  headOffice,
}: {
  resource: Resource
  rows: Row[]
  refs: RefOptions
  branches: BranchChoice[]
  activeBranch: string | null
  headOffice: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  const [selected, setSelected] = useState<string | 'new' | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [message, setMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null)
  const [uploading, setUploading] = useState(false)

  const writableBranches = branches.filter((b) => b.writable)
  const branchName = (id: unknown) => branches.find((b) => b.id === id)?.name ?? (id ? 'Another branch' : 'All branches')
  const columns = resource.fields.filter((f) => f.column)
  const showBranchColumn = (resource.branch === 'required' || resource.branch === 'optional') && !activeBranch && branches.length > 1

  const canCreate =
    !resource.noCreate &&
    (resource.branch === 'required' ? writableBranches.length > 0 : headOffice)

  function open(row: Row | null) {
    setMessage(null)
    if (row) {
      setSelected(row.id as string)
      setDraft(draftFromRow(resource, row, null))
    } else {
      const defaultBranch =
        resource.branch === 'required'
          ? (writableBranches.find((b) => b.id === activeBranch)?.id ?? (writableBranches.length === 1 ? writableBranches[0]!.id : ''))
          : resource.branch === 'optional'
            ? (activeBranch ?? null)
            : null
      setSelected('new')
      setDraft(draftFromRow(resource, null, defaultBranch))
    }
  }

  const set = (name: string, value: unknown) => setDraft((d) => ({ ...d, [name]: value }))

  function optionsFor(field: Field) {
    const all = refs[field.ref!.table] ?? []
    if (!field.ref?.branchScoped) return all
    const branch = draft.branch_id
    return branch ? all.filter((o) => o.branch_id === branch) : all
  }

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setMessage(null)
    const payload: Draft = { ...draft }
    for (const f of resource.fields) {
      if ((f.type === 'number' || f.type === 'money') && payload[f.name] === '') payload[f.name] = f.nullable ? null : Number.NaN
    }
    start(async () => {
      const result = await saveRecord(resource.key, selected === 'new' ? '' : (selected ?? ''), payload)
      if (result.error) {
        setMessage({ kind: 'error', text: result.error })
        return
      }
      setMessage({ kind: 'ok', text: `Saved.` })
      if (selected === 'new' && result.id) setSelected(result.id)
      router.refresh()
    })
  }

  function remove() {
    if (!selected || selected === 'new') return
    if (!window.confirm(`Delete this ${resource.singular}? This cannot be undone.`)) return
    start(async () => {
      const result = await deleteRecord(resource.key, selected)
      if (result.error) {
        setMessage({ kind: 'error', text: result.error })
        return
      }
      setSelected(null)
      setMessage({ kind: 'ok', text: 'Deleted.' })
      router.refresh()
    })
  }

  async function upload(field: Field, file: File | undefined) {
    if (!file) return
    setUploading(true)
    setMessage(null)
    const formData = new FormData()
    formData.set('file', file)
    const result = await uploadPhoto(formData)
    setUploading(false)
    if (result.error) setMessage({ kind: 'error', text: result.error })
    else set(field.name, result.url)
  }

  function cell(field: Field, row: Row) {
    const v = row[field.name]
    switch (field.type) {
      case 'boolean':
        return <span className={`adm-badge ${v ? 'ok' : ''}`}>{v ? 'Yes' : 'No'}</span>
      case 'money':
        return formatMoney(v)
      case 'ref': {
        const label = (refs[field.ref!.table] ?? []).find((o) => o.value === v)?.label
        return label ?? '—'
      }
      case 'select':
        return field.options?.find((o) => o.value === v)?.label.split(' ')[0] ?? String(v ?? '')
      case 'image':
        return v ? <img src={String(v)} alt="" style={{ width: 56, height: 40, objectFit: 'cover' }} /> : '—'
      default:
        return v === null || v === undefined || v === '' ? '—' : String(v)
    }
  }

  const emptyText = useMemo(
    () => (canCreate ? `No ${resource.title.toLowerCase()} yet. Add the first one.` : `No ${resource.title.toLowerCase()} to show.`),
    [canCreate, resource.title],
  )

  const editing = selected !== null
  const isNew = selected === 'new'

  return (
    <div className={editing ? 'adm-split' : undefined}>
      <div>
        <div className="adm-toolbar">
          {canCreate ? (
            <button type="button" className="adm-button" onClick={() => open(null)}>
              Add {resource.singular}
            </button>
          ) : null}
          <span className="adm-muted">
            {rows.length} {rows.length === 1 ? 'record' : 'records'}
            {activeBranch ? ` in ${branchName(activeBranch)}` : ''}
          </span>
        </div>
        {!editing && message ? <p className={`adm-message ${message.kind}`}>{message.text}</p> : null}
        <div className="adm-table-wrap">
          {rows.length === 0 ? (
            <p className="adm-empty">{emptyText}</p>
          ) : (
            <table className="adm-table">
              <thead>
                <tr>
                  {showBranchColumn ? <th>Branch</th> : null}
                  {columns.map((f) => (
                    <th key={f.name} className={f.type === 'money' || f.type === 'number' ? 'num' : undefined}>
                      {f.label}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={String(row.id)} className={row.id === selected ? 'selected' : undefined}>
                    {showBranchColumn ? <td>{resource.branch === 'self' ? '' : branchName(row.branch_id)}</td> : null}
                    {columns.map((f) => (
                      <td key={f.name} className={f.type === 'money' || f.type === 'number' ? 'num' : undefined}>
                        {cell(f, row)}
                      </td>
                    ))}
                    <td>
                      <button type="button" className="adm-link" onClick={() => open(row)}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {editing ? (
        <form className="adm-card adm-form" onSubmit={submit}>
          <div className="adm-card-head">
            <h2>{isNew ? `New ${resource.singular}` : `Edit ${resource.singular}`}</h2>
            <button type="button" className="adm-link" onClick={() => setSelected(null)}>
              Close
            </button>
          </div>

          {resource.branch === 'required' || resource.branch === 'optional' ? (
            <label>
              Branch
              <select
                className="adm-select"
                value={String(draft.branch_id ?? '')}
                disabled={!isNew}
                onChange={(e) => setDraft((d) => ({ ...d, branch_id: e.target.value || null }))}
                required={resource.branch === 'required'}
              >
                {resource.branch === 'optional' ? <option value="">All branches (head office)</option> : <option value="">Choose a branch</option>}
                {(isNew ? writableBranches : branches).map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <div className="adm-grid-2">
            {resource.fields.map((f) => (
              <div key={f.name} style={{ gridColumn: f.half ? undefined : '1 / -1' }}>
                <FieldInput
                  field={f}
                  value={draft[f.name]}
                  onChange={(v) => set(f.name, v)}
                  options={f.type === 'ref' ? optionsFor(f) : undefined}
                  onUpload={(file) => upload(f, file)}
                  uploading={uploading}
                />
              </div>
            ))}
          </div>

          {message ? <p className={`adm-message ${message.kind}`}>{message.text}</p> : null}
          <div className="adm-actions">
            <button className="adm-button" disabled={pending || uploading}>
              {pending ? 'Saving…' : 'Save'}
            </button>
            {!isNew && !resource.noDelete ? (
              <button type="button" className="adm-button danger" disabled={pending} onClick={remove}>
                Delete
              </button>
            ) : null}
          </div>
        </form>
      ) : null}
    </div>
  )
}

function FieldInput({
  field,
  value,
  onChange,
  options,
  onUpload,
  uploading,
}: {
  field: Field
  value: unknown
  onChange: (value: unknown) => void
  options?: { value: string; label: string }[]
  onUpload: (file: File | undefined) => void
  uploading: boolean
}) {
  const help = field.help ? <small>{field.help}</small> : null
  const label = field.label + (field.required ? ' *' : '')

  switch (field.type) {
    case 'boolean':
      return (
        <label className="adm-check">
          <input type="checkbox" checked={Boolean(value)} onChange={(e) => onChange(e.target.checked)} />
          {field.label}
        </label>
      )
    case 'textarea':
      return (
        <label>
          {label}
          <textarea value={String(value ?? '')} onChange={(e) => onChange(e.target.value)} required={field.required} />
          {help}
        </label>
      )
    case 'number':
    case 'money':
      return (
        <label>
          {label}
          <input
            type="number"
            inputMode={field.type === 'money' ? 'numeric' : 'decimal'}
            step={field.type === 'money' ? 1 : 'any'}
            min={field.min}
            max={field.max}
            value={value === null || value === undefined || Number.isNaN(value) ? '' : String(value)}
            onChange={(e) => onChange(e.target.value === '' ? (field.nullable ? null : '') : Number(e.target.value))}
            required={field.required}
          />
          {help}
        </label>
      )
    case 'select':
      return (
        <label>
          {label}
          <select className="adm-select" value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
            {field.options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
        </label>
      )
    case 'ref':
      return (
        <label>
          {label}
          <select
            className="adm-select"
            value={String(value ?? '')}
            onChange={(e) => onChange(e.target.value === '' ? (field.nullable ? null : '') : e.target.value)}
            required={field.required}
          >
            <option value="">{field.nullable ? 'None' : 'Choose…'}</option>
            {options?.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          {help}
        </label>
      )
    case 'date':
    case 'datetime':
    case 'time':
      return (
        <label>
          {label}
          <input
            type={field.type === 'datetime' ? 'datetime-local' : field.type}
            value={String(value ?? '')}
            onChange={(e) => onChange(e.target.value === '' ? (field.nullable ? null : '') : e.target.value)}
            required={field.required}
          />
          {field.type === 'datetime' ? <small>Kampala time.</small> : null}
          {help}
        </label>
      )
    case 'image':
      return (
        <div className="adm-field">
          <span>{label}</span>
          {value ? <img src={String(value)} alt="" style={{ width: '100%', maxHeight: 220, objectFit: 'cover' }} /> : null}
          <input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={(e) => onUpload(e.target.files?.[0])} />
          <small>{uploading ? 'Uploading…' : 'JPG, PNG, WebP or AVIF, up to 15 MB.'}</small>
          {value ? (
            <button type="button" className="adm-link" onClick={() => onChange('')}>
              Remove photo
            </button>
          ) : null}
          {help}
        </div>
      )
    default:
      return (
        <label>
          {label}
          <input
            type="text"
            value={String(value ?? '')}
            onChange={(e) => onChange(field.nullable && e.target.value === '' ? null : e.target.value)}
            required={field.required}
            maxLength={500}
          />
          {help}
        </label>
      )
  }
}
