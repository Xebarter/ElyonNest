'use server'

import { z } from 'zod'
import { revalidatePath } from 'next/cache'
import { createClient } from '@/lib/supabase/server'
import { AuthError, requirePermission } from '@/lib/auth/session'
import { safeLink } from '@/lib/tour'

const MEDIA_PREFIX = () => `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/tour-media/`

const schema = z
  .object({
    id: z.union([z.uuid(), z.literal('')]),
    title: z.string().trim().min(1).max(160),
    eyebrow: z.string().max(120),
    description: z.string().max(5000),
    category: z.enum(['hero', 'apartment', 'facility', 'service', 'gallery', 'promotion']),
    layout: z.enum(['split', 'full']),
    animation: z.enum(['fade', 'rise', 'none']),
    media_url: z.string().max(2000),
    media_type: z.enum(['image', 'video']),
    media_alt: z.string().max(300),
    occupancy: z.string().max(160),
    price: z.string().max(160),
    cta_label: z.string().max(100),
    cta_url: z.string().max(2000),
    sort_order: z.coerce.number().int().min(-100000).max(100000),
    published: z.boolean(),
    branch_id: z.union([z.uuid(), z.null()]),
  })
  .strict()
  .refine((v) => !v.cta_url || !!safeLink(v.cta_url), 'Please enter a valid CTA destination.')
  .refine((v) => !v.media_url || v.media_url.startsWith(MEDIA_PREFIX()), 'Please use an uploaded tour image or video.')
  .refine((v) => v.media_type !== 'image' || !v.media_url || !!v.media_alt.trim(), 'Please describe the image for accessibility.')

type Fail = { error: string; id?: undefined; url?: undefined; media_type?: undefined; success?: undefined }
type Ok<T> = T & { error?: undefined }

function fail(error: unknown, fallback: string): Fail {
  if (error instanceof AuthError) return { error: error.message }
  return { error: error instanceof Error ? error.message : fallback }
}

export async function saveSection(input: unknown): Promise<Fail | Ok<{ id: string }>> {
  try {
    const parsed = schema.safeParse(input)
    if (!parsed.success) return { error: parsed.error.issues[0]?.message || 'Please check your section.' }
    const { id, ...fields } = parsed.data
    await requirePermission('content.manage', fields.branch_id)

    const supabase = await createClient()
    const record = { ...fields, updated_at: new Date().toISOString() }
    const result = id
      ? await supabase.from('tour_sections').update(record).eq('id', id).select('id').single()
      : await supabase.from('tour_sections').insert(record).select('id').single()
    if (result.error) throw new Error('Could not save this section. Check that you have access to that page.')
    revalidatePath('/')
    revalidatePath('/admin/website/tour')
    return { id: result.data.id as string }
  } catch (error) {
    return fail(error, 'Could not save this section.')
  }
}

export async function deleteSection(id: string): Promise<Fail | Ok<{ success: true }>> {
  try {
    if (!z.uuid().safeParse(id).success) throw new Error('Invalid section.')
    const supabase = await createClient()
    const { data: existing } = await supabase.from('tour_sections').select('branch_id').eq('id', id).maybeSingle()
    if (!existing) throw new Error('Could not delete this section.')
    await requirePermission('content.manage', existing.branch_id)
    const { error, data } = await supabase.from('tour_sections').delete().eq('id', id).select('id').single()
    if (error || !data) throw new Error('Could not delete this section.')
    revalidatePath('/')
    revalidatePath('/admin/website/tour')
    return { success: true as const }
  } catch (error) {
    return fail(error, 'Could not delete this section.')
  }
}

export async function reorderSection(id: string, direction: 'up' | 'down'): Promise<Fail | Ok<{ success: true }>> {
  try {
    if (!z.uuid().safeParse(id).success) throw new Error('Invalid section.')
    const supabase = await createClient()
    const { data: target } = await supabase.from('tour_sections').select('branch_id').eq('id', id).maybeSingle()
    if (!target) throw new Error('Could not reorder sections.')
    await requirePermission('content.manage', target.branch_id)

    // Reorder only within the same page (same branch or the main homepage).
    const query = supabase.from('tour_sections').select('id, sort_order').order('sort_order').order('id')
    const { data: sections, error } = await (target.branch_id ? query.eq('branch_id', target.branch_id) : query.is('branch_id', null))
    if (error || !sections?.length) throw new Error('Could not reorder sections.')
    const index = sections.findIndex((section) => section.id === id)
    const swapWith = direction === 'up' ? index - 1 : index + 1
    if (index < 0 || swapWith < 0 || swapWith >= sections.length) return { success: true as const }
    const ordered = [...sections]
    const [moved] = ordered.splice(index, 1)
    if (!moved) throw new Error('Could not reorder sections.')
    ordered.splice(swapWith, 0, moved)
    const now = new Date().toISOString()
    const results = await Promise.all(
      ordered.map((section, orderIndex) =>
        supabase.from('tour_sections').update({ sort_order: (orderIndex + 1) * 10, updated_at: now }).eq('id', section.id),
      ),
    )
    if (results.some((result) => result.error)) throw new Error('Could not reorder sections.')
    revalidatePath('/')
    revalidatePath('/admin/website/tour')
    return { success: true as const }
  } catch (error) {
    return fail(error, 'Could not reorder sections.')
  }
}

const MEDIA_TYPES: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/avif': 'avif',
  'video/mp4': 'mp4',
  'video/webm': 'webm',
}

export async function uploadTourMedia(formData: FormData): Promise<Fail | Ok<{ url: string; media_type: 'image' | 'video' }>> {
  try {
    // Without a branch, requirePermission accepts any active assignment holding content.manage.
    await requirePermission('content.manage')
    const file = formData.get('file')
    if (!(file instanceof File)) return { error: 'Choose a file to upload.' }
    const extension = MEDIA_TYPES[file.type]
    if (!extension || file.size > 50 * 1024 * 1024) {
      return { error: 'Choose a JPG, PNG, WebP, AVIF, MP4 or WebM file under 50 MB.' }
    }
    const path = `${crypto.randomUUID()}.${extension}`
    const supabase = await createClient()
    const { error } = await supabase.storage.from('tour-media').upload(path, file, { contentType: file.type, upsert: false })
    if (error) return { error: 'Upload failed. Please check your connection and try again.' }
    const { data } = supabase.storage.from('tour-media').getPublicUrl(path)
    return { url: data.publicUrl, media_type: (file.type.startsWith('video/') ? 'video' : 'image') as 'image' | 'video' }
  } catch (error) {
    return fail(error, 'Upload failed.')
  }
}
