'use client'

import { useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, ChevronUp, ImagePlus, Plus, Sparkles, Trash2 } from 'lucide-react'
import {
  deleteSection,
  reorderSection,
  saveSection,
  uploadTourMedia,
} from '@/app/admin/(console)/website/tour/actions'
import {
  CTA_PRESETS,
  TOUR_CATEGORIES,
  categoryLabel,
  defaultsForCategory,
  type TourSection,
} from '@/lib/tour'

type Draft = Omit<TourSection, 'updated_at'>

const blank = (order: number): Draft => {
  const defaults = defaultsForCategory('facility')
  return {
    id: '',
    title: '',
    eyebrow: defaults.eyebrow,
    description: '',
    category: 'facility',
    layout: defaults.layout,
    animation: defaults.animation,
    media_url: '',
    media_type: 'image',
    media_alt: '',
    occupancy: '',
    price: '',
    cta_label: '',
    cta_url: '',
    sort_order: order,
    published: true,
    branch_id: null,
  }
}

export function TourEditor({
  sections,
  branches,
}: {
  sections: TourSection[]
  branches: { id: string; name: string }[]
}) {
  const router = useRouter()
  const [selected, setSelected] = useState<string | null>(sections[0]?.id ?? null)
  const [creating, setCreating] = useState(sections.length === 0)
  const [nonce, setNonce] = useState(0)
  const [pending, startTransition] = useTransition()
  const current = sections.find((section) => section.id === selected)
  const nextOrder = Math.max(0, ...sections.map((s) => s.sort_order)) + 10
  const publishedCount = sections.filter((section) => section.published).length
  const editPanelRef = useRef<HTMLElement>(null)

  function startNew() {
    setCreating(true)
    setSelected(null)
    setNonce((value) => value + 1)
    queueMicrotask(() => editPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }))
  }

  function move(id: string, direction: 'up' | 'down') {
    startTransition(async () => {
      await reorderSection(id, direction)
      router.refresh()
    })
  }

  return (
    <div className="cms-embedded">
      <div className="cms-embedded-inner">
        <div className="cms-workspace">
          <div className="cms-heading">
            <div>
              <span className="cms-kicker">HOMEPAGE STORIES</span>
              <h1>Post a story.</h1>
              <p>
                Add a photo, write a short chapter, and publish. Guests see only published stories on the homepage tour.
                {` ${publishedCount} live · ${sections.length} total.`}
              </p>
            </div>
            <button className="cms-button" type="button" onClick={startNew}>
              <Plus size={16} /> New story
            </button>
          </div>

          <div className="cms-flow-hint">
            <span><strong>1</strong> Photo or video</span>
            <span><strong>2</strong> Title &amp; story</span>
            <span><strong>3</strong> Publish</span>
          </div>

          <div className="cms-columns">
            <section className="cms-list">
              <div className="cms-list-heading">
                <div>
                  <h2>Your chapters</h2>
                  <p>Top to bottom is the guest journey. Use arrows to reorder.</p>
                </div>
              </div>
              {sections.length === 0 && (
                <p className="cms-list-empty">No stories yet. Start with a photo and a headline.</p>
              )}
              {sections.map((section, index) => (
                <div
                  key={section.id}
                  className={`cms-list-item ${selected === section.id && !creating ? 'active' : ''}`}
                >
                  <div className="cms-list-item-actions">
                    <button type="button" aria-label="Move up" disabled={pending || index === 0} onClick={() => move(section.id, 'up')}>
                      <ChevronUp size={15} />
                    </button>
                    <button
                      type="button"
                      aria-label="Move down"
                      disabled={pending || index === sections.length - 1}
                      onClick={() => move(section.id, 'down')}
                    >
                      <ChevronDown size={15} />
                    </button>
                  </div>
                  <button
                    type="button"
                    className="cms-list-item-select"
                    onClick={() => {
                      setCreating(false)
                      setSelected(section.id)
                      setNonce((value) => value + 1)
                      queueMicrotask(() =>
                        editPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
                      )
                    }}
                  >
                    <span className="cms-list-thumb" aria-hidden="true">
                      {section.media_url ? (
                        section.media_type === 'video' ? (
                          <video src={section.media_url} muted playsInline />
                        ) : (
                          <img src={section.media_url} alt="" />
                        )
                      ) : (
                        <span />
                      )}
                    </span>
                    <span>
                      <strong>{section.title || 'Untitled story'}</strong>
                      <small>
                        {categoryLabel(section.category)} · {section.published ? 'Live' : 'Draft'}
                      </small>
                    </span>
                    <span aria-hidden="true">›</span>
                  </button>
                </div>
              ))}
              <div className="cms-list-footer">
                <button type="button" className="cms-ghost-button" onClick={startNew}>
                  <Plus size={15} /> Add another story
                </button>
              </div>
            </section>

            <section className="cms-edit-panel" ref={editPanelRef}>
              {creating || current ? (
                <SectionForm
                  key={`${selected ?? 'new'}-${nonce}`}
                  branches={branches}
                  initial={current && !creating ? current : blank(nextOrder)}
                  onSaved={(id) => {
                    setCreating(false)
                    setSelected(id)
                    router.refresh()
                  }}
                  onDeleted={() => {
                    setCreating(false)
                    setSelected(null)
                    router.refresh()
                  }}
                  onCancelNew={
                    creating && sections.length > 0
                      ? () => {
                          setCreating(false)
                          setSelected(sections[0]?.id ?? null)
                          setNonce((value) => value + 1)
                        }
                      : undefined
                  }
                />
              ) : (
                <div className="cms-placeholder">
                  <span className="cms-kicker">READY WHEN YOU ARE</span>
                  <h2>Share the next chapter.</h2>
                  <p>Drop in a photo, write a few lines, and publish it to the homepage tour.</p>
                  <button className="cms-button" type="button" onClick={startNew}>
                    <Plus size={16} /> New story
                  </button>
                </div>
              )}
            </section>
          </div>
        </div>
      </div>
    </div>
  )
}

function SectionForm({
  branches,
  initial,
  onSaved,
  onDeleted,
  onCancelNew,
}: {
  branches: { id: string; name: string }[]
  initial: Draft
  onSaved: (id: string) => void
  onDeleted: () => void
  onCancelNew?: () => void
}) {
  const [draft, setDraft] = useState<Draft>(() => {
    const { updated_at: _updatedAt, ...fields } = initial as TourSection
    return fields
  })
  const [message, setMessage] = useState('')
  const [messageTone, setMessageTone] = useState<'ok' | 'error'>('ok')
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [showMore, setShowMore] = useState(false)
  const [pending, startTransition] = useTransition()
  const fileInputRef = useRef<HTMLInputElement>(null)
  const isNew = !draft.id
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((old) => ({ ...old, [key]: value }))

  function applyCategory(category: Draft['category']) {
    const defaults = defaultsForCategory(category)
    setDraft((old) => ({
      ...old,
      category,
      layout: defaults.layout,
      animation: defaults.animation,
      eyebrow: old.eyebrow.trim() ? old.eyebrow : defaults.eyebrow,
    }))
  }

  async function upload(file?: File | null) {
    if (!file) return
    setUploading(true)
    setMessage('')
    const formData = new FormData()
    formData.set('file', file)
    const result = await uploadTourMedia(formData)
    if (result.error) {
      setMessageTone('error')
      setMessage(result.error)
    } else if (result.url && result.media_type) {
      setDraft((old) => ({
        ...old,
        media_url: result.url!,
        media_type: result.media_type!,
        media_alt: old.media_alt.trim() || old.title.trim() || file.name.replace(/\.[^.]+$/, ''),
      }))
      setMessageTone('ok')
      setMessage('Photo ready — add your title and story, then publish.')
    }
    setUploading(false)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  function save(publish: boolean) {
    setMessage('')
    const payload: Draft = {
      ...draft,
      published: publish,
      media_alt: draft.media_alt.trim() || draft.title.trim(),
      eyebrow: draft.eyebrow.trim() || defaultsForCategory(draft.category).eyebrow,
    }
    startTransition(async () => {
      const result = await saveSection(payload)
      if (result.error) {
        setMessageTone('error')
        setMessage(result.error)
      } else if (result.id) {
        setDraft((old) => ({ ...old, id: result.id!, published: publish }))
        setMessageTone('ok')
        setMessage(publish ? 'Story is live on the homepage.' : 'Draft saved. Publish whenever you’re ready.')
        onSaved(result.id)
      }
    })
  }

  function remove() {
    if (!confirm('Delete this story? This cannot be undone.')) return
    startTransition(async () => {
      const result = await deleteSection(draft.id)
      if (result.error) {
        setMessageTone('error')
        setMessage(result.error)
      } else onDeleted()
    })
  }

  return (
    <form
      className="cms-edit-form"
      onSubmit={(event) => {
        event.preventDefault()
        save(true)
      }}
    >
      <div className="cms-form-heading">
        <div>
          <span className="cms-kicker">{isNew ? 'NEW STORY' : 'EDIT STORY'}</span>
          <h2>{draft.title || (isNew ? 'What do you want to share?' : 'Untitled story')}</h2>
          <p>Keep it simple: photo, headline, a few lines. Advanced layout stays optional.</p>
        </div>
        <span className={`cms-status ${draft.published ? 'published' : ''}`}>
          {draft.published ? 'Live' : 'Draft'}
        </span>
      </div>

      <fieldset className="cms-story-step">
        <legend>What kind of story is this?</legend>
        <div className="cms-type-grid" role="radiogroup" aria-label="Story type">
          {TOUR_CATEGORIES.map((item) => (
            <button
              key={item.value}
              type="button"
              role="radio"
              aria-checked={draft.category === item.value}
              className={draft.category === item.value ? 'active' : ''}
              onClick={() => applyCategory(item.value)}
            >
              <strong>{item.label}</strong>
              <small>{item.hint}</small>
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="cms-story-step">
        <legend>Where should it appear?</legend>
        <label>
          <select
            value={draft.branch_id ?? ''}
            onChange={(event) => set('branch_id', event.target.value || null)}
          >
            <option value="">Main homepage tour</option>
            {branches.map((branch) => (
              <option key={branch.id} value={branch.id}>
                {branch.name} page
              </option>
            ))}
          </select>
        </label>
      </fieldset>

      <fieldset className="cms-story-step">
        <legend>Add a photo or short video</legend>
        <div
          className={`cms-dropzone ${dragging ? 'dragging' : ''} ${draft.media_url ? 'has-media' : ''}`}
          onDragEnter={(event) => {
            event.preventDefault()
            setDragging(true)
          }}
          onDragOver={(event) => event.preventDefault()}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false)
          }}
          onDrop={(event) => {
            event.preventDefault()
            setDragging(false)
            void upload(event.dataTransfer.files?.[0])
          }}
        >
          {draft.media_url ? (
            <div className="cms-media-preview">
              {draft.media_type === 'video' ? (
                <video src={draft.media_url} controls />
              ) : (
                <img src={draft.media_url} alt={draft.media_alt || draft.title || 'Uploaded media preview'} />
              )}
              <div className="cms-media-toolbar">
                <button type="button" className="cms-ghost-button" onClick={() => fileInputRef.current?.click()} disabled={uploading}>
                  <ImagePlus size={15} /> Replace
                </button>
                <button type="button" className="cms-link" onClick={() => set('media_url', '')}>
                  Remove
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              className="cms-dropzone-empty"
              disabled={uploading}
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus size={28} />
              <strong>{uploading ? 'Uploading…' : 'Drop a photo here, or click to upload'}</strong>
              <small>JPG, PNG, WebP, AVIF, MP4 or WebM · up to 50 MB</small>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm"
            disabled={uploading}
            hidden
            onChange={(event) => void upload(event.target.files?.[0])}
          />
        </div>
      </fieldset>

      <fieldset className="cms-story-step">
        <legend>Write the chapter</legend>
        <div className="cms-form-stack">
          <label>
            Headline
            <input
              required
              maxLength={160}
              value={draft.title}
              onChange={(event) => set('title', event.target.value)}
              placeholder="A little more room to unwind"
              autoFocus={isNew}
            />
          </label>
          <label>
            Story
            <textarea
              rows={5}
              maxLength={5000}
              value={draft.description}
              onChange={(event) => set('description', event.target.value)}
              placeholder="A couple of warm sentences guests will read while scrolling."
            />
          </label>
          {draft.category === 'apartment' ? (
            <div className="cms-inline-fields">
              <label>
                Sleeps
                <input
                  maxLength={160}
                  value={draft.occupancy}
                  onChange={(event) => set('occupancy', event.target.value)}
                  placeholder="Up to 2 guests"
                />
              </label>
              <label>
                From
                <input
                  maxLength={160}
                  value={draft.price}
                  onChange={(event) => set('price', event.target.value)}
                  placeholder="UGX 250,000 / night"
                />
              </label>
            </div>
          ) : null}
        </div>
      </fieldset>

      <fieldset className="cms-story-step">
        <legend>Button guests can tap (optional)</legend>
        <div className="cms-presets">
          {CTA_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              className={draft.cta_label === preset.label ? 'active' : ''}
              onClick={() =>
                setDraft((old) => ({
                  ...old,
                  cta_label: preset.label,
                  cta_url: preset.url,
                }))
              }
            >
              {preset.label}
            </button>
          ))}
          {(draft.cta_label || draft.cta_url) && (
            <button
              type="button"
              onClick={() => setDraft((old) => ({ ...old, cta_label: '', cta_url: '' }))}
            >
              No button
            </button>
          )}
        </div>
        {(draft.cta_label || draft.cta_url) && (
          <div className="cms-inline-fields cms-cta-fields">
            <label>
              Button text
              <input
                maxLength={100}
                value={draft.cta_label}
                onChange={(event) => set('cta_label', event.target.value)}
                placeholder="Book Now"
              />
            </label>
            <label>
              Goes to
              <input
                maxLength={2000}
                value={draft.cta_url}
                onChange={(event) => set('cta_url', event.target.value)}
                placeholder="mailto:hello@elyonnest.com"
              />
            </label>
          </div>
        )}
      </fieldset>

      <div className="cms-more">
        <button type="button" className="cms-more-toggle" onClick={() => setShowMore((value) => !value)}>
          <Sparkles size={15} />
          {showMore ? 'Hide extra options' : 'Extra options'}
          <ChevronDown size={15} className={showMore ? 'open' : ''} />
        </button>
        {showMore ? (
          <div className="cms-form-grid cms-more-grid">
            <label>
              Small label above the headline
              <input
                maxLength={120}
                value={draft.eyebrow}
                onChange={(event) => set('eyebrow', event.target.value)}
                placeholder={defaultsForCategory(draft.category).eyebrow}
              />
            </label>
            <label>
              Image description
              <input
                maxLength={300}
                value={draft.media_alt}
                onChange={(event) => set('media_alt', event.target.value)}
                placeholder={draft.title || 'Describe the photo'}
              />
              <small>Filled automatically from the headline if you leave it blank.</small>
            </label>
            <label>
              Layout
              <select value={draft.layout} onChange={(event) => set('layout', event.target.value as Draft['layout'])}>
                <option value="split">Split screen</option>
                <option value="full">Full-width cinematic</option>
              </select>
            </label>
            <label>
              Animation
              <select
                value={draft.animation}
                onChange={(event) => set('animation', event.target.value as Draft['animation'])}
              >
                <option value="fade">Fade in</option>
                <option value="rise">Rise in</option>
                <option value="none">None</option>
              </select>
            </label>
          </div>
        ) : null}
      </div>

      {message ? (
        <p className={`cms-message ${messageTone === 'error' ? 'is-error' : ''}`} role="status">
          {message}
        </p>
      ) : null}

      <div className="cms-form-actions cms-sticky-actions">
        <div className="cms-action-row">
          <button className="cms-button" type="submit" disabled={pending || uploading}>
            {pending ? 'Publishing…' : isNew ? 'Publish story' : 'Save & publish'}
          </button>
          <button
            type="button"
            className="cms-secondary"
            disabled={pending || uploading}
            onClick={() => save(false)}
          >
            {pending ? 'Saving…' : 'Save draft'}
          </button>
          {onCancelNew ? (
            <button type="button" className="cms-link" disabled={pending} onClick={onCancelNew}>
              Cancel
            </button>
          ) : null}
        </div>
        {draft.id ? (
          <button type="button" className="cms-delete" disabled={pending} onClick={remove}>
            <Trash2 size={15} /> Delete
          </button>
        ) : null}
      </div>
    </form>
  )
}
