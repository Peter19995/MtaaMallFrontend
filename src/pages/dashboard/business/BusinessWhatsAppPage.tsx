import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeftIcon, ArrowPathIcon, ChatBubbleLeftRightIcon, ClipboardDocumentIcon,
  EllipsisVerticalIcon, FaceSmileIcon, MagnifyingGlassIcon, PaperAirplaneIcon,
  PaperClipIcon,
} from '@heroicons/react/24/outline'
import {
  enableWhatsAppChannelRequest, getWhatsAppChannelRequest, listWhatsAppConversationsRequest,
  listWhatsAppMessagesRequest, replyToWhatsAppConversationRequest, getWhatsAppMediaRequest,
  type WhatsAppConversation, type WhatsAppInboxScope, type WhatsAppMessage,
} from '@api/modules/whatsapp.api'
import { useAuth } from '@hooks/useAuth'

const messageTime = (value: string) => new Intl.DateTimeFormat('en-KE', { hour: '2-digit', minute: '2-digit' }).format(new Date(value))
const conversationTime = (value: string) => {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return messageTime(value)
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return new Intl.DateTimeFormat('en-KE', { day: '2-digit', month: '2-digit', year: date.getFullYear() === today.getFullYear() ? undefined : '2-digit' }).format(date)
}
const dayLabel = (value: string) => {
  const date = new Date(value)
  const today = new Date()
  if (date.toDateString() === today.toDateString()) return 'TODAY'
  const yesterday = new Date(today); yesterday.setDate(today.getDate() - 1)
  if (date.toDateString() === yesterday.toDateString()) return 'YESTERDAY'
  return new Intl.DateTimeFormat('en-KE', { day: 'numeric', month: 'long', year: 'numeric' }).format(date).toUpperCase()
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || '?'
const errorText = (error: unknown) => {
  const candidate = error as { response?: { data?: { detail?: string | { message?: string } } }; message?: string }
  const detail = candidate.response?.data?.detail
  return typeof detail === 'string' ? detail : detail?.message ?? candidate.message ?? 'The request could not be completed.'
}

function WhatsAppMedia({ message }: { message: WhatsAppMessage }) {
  const media = message.media
  const attachment = useQuery({
    queryKey: ['whatsapp-media', message.id],
    queryFn: () => getWhatsAppMediaRequest(media!.url!),
    enabled: media?.status === 'available' && Boolean(media.url),
    staleTime: 5 * 60_000,
  })
  const [objectUrl, setObjectUrl] = useState<string | null>(null)
  useEffect(() => {
    if (!attachment.data) { setObjectUrl(null); return }
    const url = URL.createObjectURL(attachment.data)
    setObjectUrl(url)
    return () => URL.revokeObjectURL(url)
  }, [attachment.data])

  if (!media) return null
  if (media.status === 'pending') {
    return <div className="mb-2 h-32 w-48 animate-pulse rounded-xl bg-slate-200" aria-label="Loading WhatsApp attachment" />
  }
  if (media.status === 'failed') {
    return <p className="mb-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-text-secondary">This {message.message_type} could not be downloaded.</p>
  }
  if (attachment.isPending) return <div className="mb-2 h-32 w-48 animate-pulse rounded-xl bg-slate-200" aria-label="Loading WhatsApp attachment" />
  if (attachment.isError || !objectUrl) return <p className="mb-2 rounded-lg bg-slate-100 px-3 py-2 text-xs text-text-secondary">This {message.message_type} could not be downloaded.</p>
  const mime = media.mime_type || attachment.data?.type || ''
  const safeImageTypes = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
  if ((message.message_type === 'sticker' && mime === 'image/webp') || safeImageTypes.has(mime)) {
    return <a href={objectUrl} target="_blank" rel="noreferrer" aria-label="Open image attachment"><img src={objectUrl} alt={media.file_name || (message.message_type === 'sticker' ? 'WhatsApp sticker' : 'WhatsApp image')} className={`${message.message_type === 'sticker' ? 'max-h-44 max-w-44' : 'max-h-80 max-w-full'} mb-2 rounded-xl object-contain`} /></a>
  }
  if (mime.startsWith('video/')) return <video src={objectUrl} controls preload="metadata" className="mb-2 max-h-80 max-w-full rounded-xl" />
  if (mime.startsWith('audio/')) return <audio src={objectUrl} controls preload="metadata" className="mb-2 max-w-full" />
  return <a href={objectUrl} download={media.file_name || undefined} className="mb-2 block rounded-lg bg-slate-100 px-3 py-2 text-sm font-semibold text-primary underline">{media.file_name || 'Download attachment'}</a>
}

export default function BusinessWhatsAppPage({ scope = 'business' }: { scope?: WhatsAppInboxScope }) {
  const { hasPermission } = useAuth()
  const isPlatform = scope === 'platform'
  const canReply = hasPermission(isPlatform ? 'platform.whatsapp.reply' : 'communications.whatsapp.reply')
  const queryClient = useQueryClient()
  const [selected, setSelected] = useState<WhatsAppConversation | null>(null)
  const [reply, setReply] = useState('')
  const [search, setSearch] = useState('')
  const [copied, setCopied] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const channel = useQuery({ queryKey: ['business-whatsapp-channel'], queryFn: getWhatsAppChannelRequest, enabled: !isPlatform })
  const conversations = useQuery({ queryKey: [scope, 'whatsapp-conversations'], queryFn: () => listWhatsAppConversationsRequest(scope), enabled: isPlatform || Boolean(channel.data?.enabled), refetchInterval: 15_000 })
  const messages = useQuery({ queryKey: [scope, 'whatsapp-messages', selected?.id], queryFn: () => listWhatsAppMessagesRequest(selected!.id, scope), enabled: Boolean(selected), refetchInterval: 10_000 })
  const enable = useMutation({ mutationFn: enableWhatsAppChannelRequest, onSuccess: data => queryClient.setQueryData(['business-whatsapp-channel'], data) })
  const send = useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) => replyToWhatsAppConversationRequest(id, body, scope),
    onSuccess: async () => { setReply(''); await Promise.all([queryClient.invalidateQueries({ queryKey: [scope, 'whatsapp-messages', selected?.id] }), queryClient.invalidateQueries({ queryKey: [scope, 'whatsapp-conversations'] })]) },
  })
  useEffect(() => {
    if (!selected && conversations.data?.length) setSelected(conversations.data[0])
    if (selected && conversations.data && !conversations.data.some(row => row.id === selected.id)) setSelected(null)
  }, [conversations.data, selected])
  useEffect(() => {
    if (messages.data?.length) messagesEndRef.current?.scrollIntoView({ block: 'end' })
  }, [messages.data, selected?.id])
  const submit = (event: FormEvent) => { event.preventDefault(); const body = reply.trim(); if (selected && body) send.mutate({ id: selected.id, body }) }
  const handleReplyKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); event.currentTarget.form?.requestSubmit() }
  }
  const copyLink = async () => { if (!channel.data?.chat_url) return; await navigator.clipboard.writeText(channel.data.chat_url); setCopied(true); window.setTimeout(() => setCopied(false), 1800) }
  const filteredConversations = conversations.data?.filter(row => `${row.customer_name} ${row.customer_phone}`.toLowerCase().includes(search.trim().toLowerCase())) ?? []

  if (!isPlatform && channel.isPending) return <div className="rounded-2xl border border-border bg-white p-8" role="status">Loading WhatsApp inbox…</div>
  if (!isPlatform && channel.isError) return <div className="rounded-2xl border border-error/20 bg-error/5 p-6 text-error">{errorText(channel.error)}</div>
  if (!isPlatform && !channel.data?.enabled) return <section className="mx-auto max-w-3xl rounded-3xl border border-border bg-white p-7 shadow-sm sm:p-10">
    <span className="grid h-14 w-14 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><ChatBubbleLeftRightIcon className="h-7 w-7" /></span>
    <h1 className="mt-5 text-2xl font-bold text-text">Connect your business inbox</h1>
    <p className="mt-2 max-w-2xl text-sm leading-6 text-text-secondary">Enable a business-specific MtaaMall WhatsApp link. Messages started from that link are routed only to this workspace, so another seller can never read them.</p>
    {enable.isError && <p className="mt-4 rounded-xl bg-error/5 p-3 text-sm text-error">{errorText(enable.error)}</p>}
    {canReply && <button type="button" onClick={() => enable.mutate()} disabled={enable.isPending} className="mt-6 rounded-xl bg-primary px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-primary-dark disabled:opacity-50">{enable.isPending ? 'Enabling…' : 'Enable WhatsApp inbox'}</button>}
  </section>

  return <div className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-4">
      <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#008069]">Customer conversations</p><h1 className="mt-1 text-2xl font-bold text-text">WhatsApp inbox</h1></div>
      <button type="button" onClick={() => void conversations.refetch()} className="inline-flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-2.5 text-sm font-semibold text-text-secondary shadow-sm transition hover:border-[#00a884] hover:text-[#008069]"><ArrowPathIcon className="h-4 w-4" />Refresh</button>
    </header>
    {!isPlatform && <section className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-4">
      <div><p className="text-sm font-bold text-emerald-950">Your customer chat link</p><p className="mt-1 text-xs text-emerald-800">Use this link on your storefront, adverts and social profiles so messages reach the correct business.</p></div>
      <button type="button" onClick={copyLink} disabled={!channel.data?.chat_url} className="inline-flex items-center gap-2 rounded-xl border border-emerald-200 bg-white px-4 py-2.5 text-sm font-semibold text-emerald-900 hover:bg-emerald-50 disabled:opacity-50"><ClipboardDocumentIcon className="h-4 w-4" />{copied ? 'Copied' : 'Copy chat link'}</button>
    </section>}
    <section className="relative grid h-[calc(100vh-12rem)] min-h-[620px] max-h-[820px] overflow-hidden rounded-2xl border border-[#d9dbdf] bg-white shadow-lg lg:grid-cols-[360px_minmax(0,1fr)]">
      <aside className={`${selected ? 'hidden lg:flex' : 'flex'} min-h-0 flex-col border-r border-[#d9dbdf] bg-white`}>
        <div className="flex h-[64px] shrink-0 items-center justify-between bg-[#f0f2f5] px-4">
          <div className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-full bg-[#dfe5e7] text-[#54656f]"><ChatBubbleLeftRightIcon className="h-6 w-6" /></span><div><h2 className="text-sm font-semibold text-[#111b21]">Conversations</h2><p className="text-xs text-[#667781]">{conversations.data?.length ?? 0} chats</p></div></div>
          <button type="button" onClick={() => void conversations.refetch()} aria-label="Refresh conversations" className="rounded-full p-2 text-[#54656f] hover:bg-black/5"><ArrowPathIcon className="h-5 w-5" /></button>
        </div>
        <div className="border-b border-[#e9edef] bg-white px-3 py-2"><label className="flex h-9 items-center gap-3 rounded-lg bg-[#f0f2f5] px-3"><MagnifyingGlassIcon className="h-4 w-4 shrink-0 text-[#54656f]" /><span className="sr-only">Search conversations</span><input value={search} onChange={event => setSearch(event.target.value)} className="min-w-0 flex-1 bg-transparent text-sm text-[#111b21] outline-none placeholder:text-[#667781]" placeholder="Search or start new chat" /></label></div>
        <div className="min-h-0 flex-1 overflow-y-auto">
        {conversations.isPending && <p className="p-5 text-sm text-[#667781]">Loading conversations…</p>}
        {filteredConversations.map(row => <button key={row.id} type="button" onClick={() => setSelected(row)} className={`group flex w-full items-center gap-3 px-3 text-left transition ${selected?.id === row.id ? 'bg-[#f0f2f5]' : 'hover:bg-[#f5f6f6]'}`}><span className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-[#00a884] text-sm font-bold text-white">{initials(row.customer_name)}</span><span className="min-w-0 flex-1 border-b border-[#e9edef] py-4"><span className="flex items-center justify-between gap-3"><span className="truncate text-[15px] font-medium text-[#111b21]">{row.customer_name}</span><span className="shrink-0 text-[11px] text-[#667781]">{conversationTime(row.last_message_at)}</span></span><span className="mt-0.5 flex items-center gap-1 truncate text-[13px] text-[#667781]"><span className={`h-2 w-2 rounded-full ${row.status === 'open' ? 'bg-[#25d366]' : 'bg-[#8696a0]'}`} />{row.customer_phone}</span></span></button>)}
        {!conversations.isPending && !conversations.data?.length && <div className="p-7 text-center"><ChatBubbleLeftRightIcon className="mx-auto h-8 w-8 text-text-tertiary" /><p className="mt-3 text-sm font-semibold text-text">No messages yet</p><p className="mt-1 text-xs leading-5 text-text-tertiary">Share your customer chat link to route the first conversation here.</p></div>}
        {!conversations.isPending && Boolean(conversations.data?.length) && !filteredConversations.length && <p className="p-6 text-center text-sm text-[#667781]">No chats match “{search}”.</p>}
      </div></aside>
      <div className={`${selected ? 'flex' : 'hidden lg:flex'} min-h-0 min-w-0 flex-col bg-[#efeae2]`}>{!selected ? <div className="grid flex-1 place-items-center border-b-[6px] border-[#25d366] bg-[#f7f9fa] p-8 text-center"><div><span className="mx-auto grid h-20 w-20 place-items-center rounded-full bg-[#d9fdd3]"><ChatBubbleLeftRightIcon className="h-10 w-10 text-[#00a884]" /></span><p className="mt-5 text-2xl font-light text-[#41525d]">MtaaMall WhatsApp</p><p className="mx-auto mt-2 max-w-sm text-sm leading-6 text-[#667781]">Select a conversation to read messages and reply to your customers.</p></div></div> : <>
        <div className="flex h-[64px] shrink-0 items-center gap-3 bg-[#f0f2f5] px-3 sm:px-4"><button type="button" onClick={() => setSelected(null)} className="rounded-full p-1.5 text-[#54656f] hover:bg-black/5 lg:hidden" aria-label="Back to conversations"><ArrowLeftIcon className="h-5 w-5" /></button><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#00a884] text-xs font-bold text-white">{initials(selected.customer_name)}</span><div className="min-w-0 flex-1"><p className="truncate text-[15px] font-semibold text-[#111b21]">{selected.customer_name}</p><p className="truncate text-xs text-[#667781]">{selected.customer_phone}</p></div><MagnifyingGlassIcon className="h-5 w-5 text-[#54656f]" /><EllipsisVerticalIcon className="h-5 w-5 text-[#54656f]" /></div>
        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-5 sm:px-[7%]" style={{ backgroundColor: '#efeae2', backgroundImage: 'radial-gradient(circle at 20px 20px, rgba(17,27,33,.035) 1.5px, transparent 1.5px), radial-gradient(circle at 60px 60px, rgba(17,27,33,.025) 1.5px, transparent 1.5px)', backgroundSize: '80px 80px' }}>
          {messages.isPending && <p className="mx-auto w-fit rounded-lg bg-white/90 px-3 py-2 text-sm text-[#667781] shadow-sm">Loading messages…</p>}
          {messages.data?.map((message, index) => { const showDay = index === 0 || new Date(messages.data[index - 1].created_at).toDateString() !== new Date(message.created_at).toDateString(); return <div key={message.id}>{showDay && <div className="my-4 flex justify-center"><span className="rounded-lg bg-[#f5f6f6] px-3 py-1.5 text-[11px] font-medium text-[#54656f] shadow-sm">{dayLabel(message.created_at)}</span></div>}<article className={`mb-1.5 flex ${message.direction === 'outbound' ? 'justify-end' : 'justify-start'}`}><div className={`relative max-w-[88%] rounded-lg px-2.5 pb-1.5 pt-2 text-[#111b21] shadow-sm sm:max-w-[68%] ${message.direction === 'outbound' ? 'bg-[#d9fdd3]' : 'bg-white'}`}><WhatsAppMedia message={message} />{message.body && <p className="whitespace-pre-wrap pr-12 text-[14px] leading-[19px]">{message.body}</p>}{!message.body && !message.media && <p className="pr-12 text-[14px] leading-[19px]">[{message.message_type} message]</p>}<span className="float-right -mt-3.5 ml-3 flex translate-y-3.5 items-center gap-0.5 text-[10px] text-[#667781]">{messageTime(message.created_at)}{message.direction === 'outbound' && <span className={message.status === 'read' ? 'font-bold text-[#53bdeb]' : 'text-[#8696a0]'} aria-label={message.status}>✓✓</span>}</span></div></article></div> })}
          <div ref={messagesEndRef} />
        </div>
        {canReply && <form onSubmit={submit} className="flex shrink-0 items-end gap-2 bg-[#f0f2f5] px-3 py-2.5"><button type="button" aria-label="Choose emoji" className="mb-1 rounded-full p-2 text-[#54656f] hover:bg-black/5"><FaceSmileIcon className="h-6 w-6" /></button><button type="button" aria-label="Attach file" className="mb-1 hidden rounded-full p-2 text-[#54656f] hover:bg-black/5 sm:block"><PaperClipIcon className="h-6 w-6" /></button><label className="sr-only" htmlFor="whatsapp-reply">Reply</label><textarea id="whatsapp-reply" value={reply} onChange={event => setReply(event.target.value)} onKeyDown={handleReplyKeyDown} rows={1} maxLength={4096} placeholder="Type a message" className="max-h-32 min-h-[42px] flex-1 resize-none rounded-lg border-0 bg-white px-4 py-3 text-[15px] text-[#111b21] outline-none placeholder:text-[#667781] focus:ring-0" /><button type="submit" aria-label="Send WhatsApp reply" disabled={!reply.trim() || send.isPending} className="mb-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#00a884] text-white transition hover:bg-[#008069] disabled:bg-[#8696a0]"><PaperAirplaneIcon className="h-5 w-5 -rotate-45" /></button></form>}
        {send.isError && <p className="border-t border-error/20 bg-error/5 px-4 py-3 text-sm text-error">{errorText(send.error)}</p>}
      </>}</div>
    </section>
  </div>
}
