'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import { AuthError, getStaffContext, requirePermission } from '@/lib/auth/session'
import { can } from '@/lib/auth/permissions'
import { buildSchema, normaliseInput, RESOURCE_MAP, toStorageValues, MEDIA_BUCKET, type Resource } from '@/lib/admin/resources'

type Fail = { error: string; id?: undefined; url?: undefined }
type Ok<T> = T & { error?: undefined }

function pgMessage(error: { code?: string; message?: string }, resource: Resource): string {
  switch (error.code) {
    case '23505':
      return `That ${resource.singular} already exists (a name, code or address is already in use).`
    case '23503':
      return `This ${resource.singular} is still in use elsewhere, so it cannot be removed. Mark it inactive instead.`
    case '23514':
      return error.message?.includes('same branch')
        ? 'The linked records must belong to the same branch.'
        : 'One of the values is outside the allowed range. Please check the form.'
    case '42501':
      return 'You do not have permission to change that record.'
    default:
      return `Could not save this ${resource.singular}. Please try again.`
  }
}

function fail(error: unknown): Fail {
  if (error instanceof AuthError) return { error: error.message }
  return { error: error instanceof Error ? error.message : 'Something went wrong.' }
}

/** A null branch means head-office data: only head-office assignments may touch it. */
async function authorize(permission: Resource['permission'], branch: string | null) {
  const ctx = await requirePermission(permission, branch)
  if (branch === null && !ctx.assignments.some((a) => a.active && a.branch_id === null)) {
    throw new AuthError('Only head office can change this.', 'forbidden')
  }
  return ctx
}

function branchOf(resource: Resource, row: { id: string; branch_id?: string | null }) {
  return resource.branch === 'self' ? row.id : (row.branch_id ?? null)
}

export async function saveRecord(key: string, id: string, input: unknown): Promise<Fail | Ok<{ id: string }>> {
  try {
    const resource = RESOURCE_MAP.get(key)
    if (!resource) return { error: 'Unknown screen.' }
    if (id && !z.uuid().safeParse(id).success) return { error: 'Invalid record.' }
    if (!input || typeof input !== 'object') return { error: 'Please check the form.' }

    const parsed = buildSchema(resource).safeParse(normaliseInput(resource, input as Record<string, unknown>))
    if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? 'Please check the form.' }
    const values = toStorageValues(resource, parsed.data as Record<string, unknown>)

    const supabase = await createClient()
    if (id) {
      const { data: existing } = await supabase.from(resource.table).select('*').eq('id', id).maybeSingle()
      if (!existing) return { error: 'That record no longer exists, or you do not have access to it.' }
      const currentBranch = branchOf(resource, existing as { id: string; branch_id?: string | null })
      await authorize(resource.permission, currentBranch)
      if ('branch_id' in values && (values.branch_id ?? null) !== currentBranch) {
        return { error: 'A record cannot be moved to another branch. Create a new one instead.' }
      }
      const { data, error } = await supabase.from(resource.table).update(values).eq('id', id).select('id').single()
      if (error || !data) return { error: pgMessage(error ?? {}, resource) }
      revalidate(resource)
      return { id: data.id as string }
    }

    if (resource.noCreate) return { error: 'New records cannot be created here.' }
    await authorize(resource.permission, resource.branch === 'required' || resource.branch === 'optional' ? ((values.branch_id as string | null) ?? null) : null)
    const { data, error } = await supabase.from(resource.table).insert(values).select('id').single()
    if (error || !data) return { error: pgMessage(error ?? {}, resource) }
    revalidate(resource)
    return { id: data.id as string }
  } catch (error) {
    return fail(error)
  }
}

export async function deleteRecord(key: string, id: string): Promise<Fail | Ok<{ success: true }>> {
  try {
    const resource = RESOURCE_MAP.get(key)
    if (!resource || resource.noDelete) return { error: 'This cannot be deleted.' }
    if (!z.uuid().safeParse(id).success) return { error: 'Invalid record.' }
    const supabase = await createClient()
    const { data: existing } = await supabase.from(resource.table).select('*').eq('id', id).maybeSingle()
    if (!existing) return { error: 'That record no longer exists, or you do not have access to it.' }
    await authorize(resource.permission, branchOf(resource, existing as { id: string; branch_id?: string | null }))
    const { error, data } = await supabase.from(resource.table).delete().eq('id', id).select('id')
    if (error) return { error: pgMessage(error, resource) }
    if (!data?.length) return { error: 'You do not have permission to delete that.' }
    revalidate(resource)
    return { success: true }
  } catch (error) {
    return fail(error)
  }
}

function revalidate(resource: Resource) {
  revalidatePath(resource.path)
  // Public pages read these tables.
  revalidatePath('/', 'layout')
}

const MEDIA_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
}

/** Uploads a photo to the public media bucket. Needs property or content permission. */
export async function uploadPhoto(formData: FormData): Promise<Fail | Ok<{ url: string }>> {
  try {
    const ctx = await getStaffContext()
    if (!ctx) throw new AuthError('Please sign in again.', 'unauthenticated')
    if (!can(ctx.assignments, 'property.manage') && !can(ctx.assignments, 'content.manage')) {
      throw new AuthError('You do not have permission to upload photos.', 'forbidden')
    }
    const file = formData.get('file')
    if (!(file instanceof File)) return { error: 'Choose a photo to upload.' }
    const extension = MEDIA_TYPES[file.type]
    if (!extension || file.size > 15 * 1024 * 1024) return { error: 'Choose a JPG, PNG, WebP or AVIF photo under 15 MB.' }
    const path = `${crypto.randomUUID()}.${extension}`
    const supabase = await createClient()
    const { error } = await supabase.storage.from(MEDIA_BUCKET).upload(path, file, { contentType: file.type, upsert: false })
    if (error) return { error: 'Upload failed. Please try again.' }
    return { url: supabase.storage.from(MEDIA_BUCKET).getPublicUrl(path).data.publicUrl }
  } catch (error) {
    return fail(error)
  }
}
