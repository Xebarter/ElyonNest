'use client'

import { useRouter } from 'next/navigation'
import { useTransition } from 'react'
import { setActiveBranch } from '@/lib/auth/actions'

export function BranchSwitcher({
  branches,
  activeId,
  allowAll,
}: {
  branches: { id: string; name: string }[]
  activeId: string | null
  allowAll: boolean
}) {
  const router = useRouter()
  const [pending, start] = useTransition()
  if (!allowAll && branches.length <= 1) {
    return <span className="adm-badge brand">{branches[0]?.name ?? 'No branch'}</span>
  }
  return (
    <label className="adm-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <span className="adm-kicker">Branch</span>
      <select
        className="adm-select"
        style={{ width: 'auto' }}
        value={activeId ?? 'all'}
        disabled={pending}
        onChange={(event) =>
          start(async () => {
            await setActiveBranch(event.target.value)
            router.refresh()
          })
        }
      >
        {allowAll ? <option value="all">All branches</option> : null}
        {branches.map((branch) => (
          <option key={branch.id} value={branch.id}>
            {branch.name}
          </option>
        ))}
      </select>
    </label>
  )
}
