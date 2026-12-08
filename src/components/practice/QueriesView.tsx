import React, { useEffect, useMemo, useState } from 'react';
import { Send, CheckCircle2, Search } from 'lucide-react';
import { fetchQueryMessages } from '../../services/firestoreService';
import { formatDateTimeShort, formatStatusLabel, getStatusTextClass } from '../../lib/formatters';
import type { ClientQuery, QueryMessage, QueryStatus } from '../../types';

interface QueriesViewProps {
  queries: ClientQuery[];
  onSendReply: (queryRecord: ClientQuery, body: string) => Promise<void>;
  onUpdateStatus: (queryRecord: ClientQuery, status: QueryStatus) => Promise<void>;
}

export function QueriesView({ queries, onSendReply, onUpdateStatus }: QueriesViewProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | QueryStatus>('all');
  const [selectedId, setSelectedId] = useState<string>(queries[0]?.id || '');
  const [messages, setMessages] = useState<QueryMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return queries.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const hay = `${item.subject} ${item.clientName} ${item.category} ${item.lastMessagePreview}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [queries, search, statusFilter]);

  const activeQuery = queries.find((q) => q.id === selectedId) || filtered[0] || null;

  useEffect(() => {
    if (!activeQuery) {
      setMessages([]);
      return;
    }
    let mounted = true;
    setLoadingMsgs(true);
    fetchQueryMessages(activeQuery.id)
      .then((msgs) => {
        if (mounted) setMessages(msgs);
      })
      .catch(console.error)
      .finally(() => {
        if (mounted) setLoadingMsgs(false);
      });
    return () => {
      mounted = false;
    };
  }, [activeQuery?.id, activeQuery?.messageCount]);

  const handleReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuery || !replyText.trim()) return;
    setSending(true);
    try {
      await onSendReply(activeQuery, replyText.trim());
      setReplyText('');
      const updated = await fetchQueryMessages(activeQuery.id);
      setMessages(updated);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold text-slate-900 tracking-tight">
          Client Queries & Advisory Desk
        </h1>
        <p className="text-sm text-slate-500 mt-1">
          Respond to client tax questions, track open GST/ITR clarifications, and maintain an auditable communication log.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 min-h-[540px]">
        {/* Left Thread List */}
        <div className="lg:col-span-4 bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden">
          <div className="p-3 border-b border-slate-200 space-y-2.5">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search queries or clients..."
                className="w-full pl-9 pr-3 py-1.5 text-xs border border-slate-300 rounded-md"
              />
            </div>
            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-md">
              {(['all', 'open', 'in_progress', 'resolved'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`flex-1 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer ${
                    statusFilter === st ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600'
                  }`}
                >
                  {st === 'all' ? 'All' : st === 'in_progress' ? 'Active' : formatStatusLabel(st)}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
            {filtered.length === 0 ? (
              <p className="text-xs text-slate-500 text-center py-10 px-4">No client queries match your filter.</p>
            ) : (
              filtered.map((q) => (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => setSelectedId(q.id)}
                  className={`w-full text-left p-3.5 transition-colors cursor-pointer ${
                    activeQuery?.id === q.id ? 'bg-teal-50/50' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 mb-1">
                    <span className="truncate font-medium text-slate-700">{q.clientName}</span>
                    <span className={getStatusTextClass(q.status)}>{formatStatusLabel(q.status)}</span>
                  </div>
                  <p className="text-sm font-medium text-slate-900 line-clamp-1">{q.subject}</p>
                  <p className="text-xs text-slate-500 line-clamp-1 mt-0.5">{q.lastMessagePreview}</p>
                  <div className="text-[11px] text-slate-400 mt-1.5">
                    {q.category} · FY {q.financialYear} · {q.messageCount} msg
                  </div>
                </button>
              ))
            )}
          </div>
        </div>

        {/* Right Conversation Pane */}
        <div className="lg:col-span-8 bg-white border border-slate-200 rounded-lg flex flex-col overflow-hidden">
          {!activeQuery ? (
            <div className="flex-1 flex items-center justify-center p-8 text-sm text-slate-500">
              Select a client query to review conversation history and send a reply.
            </div>
          ) : (
            <>
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs text-slate-500 mb-0.5">
                    {activeQuery.clientName} · {activeQuery.category} · FY {activeQuery.financialYear} · Priority: {formatStatusLabel(activeQuery.priority)}
                  </div>
                  <h2 className="text-base font-semibold text-slate-900">{activeQuery.subject}</h2>
                </div>
                <div className="flex items-center gap-2">
                  {activeQuery.status !== 'resolved' ? (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(activeQuery, 'resolved')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-md hover:bg-emerald-100 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Resolved
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onUpdateStatus(activeQuery, 'in_progress')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer"
                    >
                      Reopen Thread
                    </button>
                  )}
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-5 space-y-4 bg-slate-50/40">
                {loadingMsgs ? (
                  <p className="text-xs text-slate-500 text-center py-6">Loading conversation...</p>
                ) : (
                  messages.map((m) => {
                    const isCa = m.senderRole === 'ca';
                    return (
                      <div
                        key={m.id}
                        className={`max-w-[85%] rounded-lg p-3.5 border text-sm ${
                          isCa
                            ? 'ml-auto bg-slate-900 text-white border-slate-900'
                            : 'bg-white text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className={`flex items-center justify-between gap-4 text-[11px] mb-1.5 ${isCa ? 'text-slate-300' : 'text-slate-500'}`}>
                          <span className="font-medium">
                            {m.senderName} ({isCa ? 'CA Firm' : 'Client'})
                          </span>
                          <span className="font-mono">{formatDateTimeShort(m.createdAt)}</span>
                        </div>
                        <p className="whitespace-pre-wrap leading-relaxed">{m.body}</p>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleReply} className="p-4 border-t border-slate-200 bg-white flex items-end gap-2.5">
                <textarea
                  rows={2}
                  maxLength={3000}
                  value={replyText}
                  onChange={(e) => setReplyText(e.target.value)}
                  placeholder="Write your CA advisory response..."
                  className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none"
                />
                <button
                  type="submit"
                  disabled={sending || !replyText.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium text-white bg-slate-900 rounded-md hover:bg-slate-800 disabled:opacity-40 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Send className="w-4 h-4" />
                  {sending ? 'Sending...' : 'Reply'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
