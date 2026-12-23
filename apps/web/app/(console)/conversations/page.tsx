'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { MarkdownAnswer, SourceQuote } from '@/components/answer';
import { useConsole } from '@/components/console-context';
import { Loader } from '@/components/loader';
import { EmptyState, ErrorState } from '@/components/states';
import {
  ApiError,
  ConversationFilters,
  ConversationMessage,
  ConversationSummary,
  deleteConversations,
  downloadConversationsCsv,
  getConversation,
  listConversations,
  TurnSource,
} from '@/lib/api';
import { formatWhen, plural, whenPhrase } from '@/lib/format';

const PAGE_SIZE = 25;

function SourcePill({ source }: { source: TurnSource }) {
  return source === 'test' ? (
    <span className="pill test" title="Asked by your team in the chat test">
      Test
    </span>
  ) : (
    <span className="pill visitor" title="Asked by a visitor in the website widget">
      Visitor
    </span>
  );
}

/** The conversation log: what visitors asked and what the bot answered, newest first. */
export default function ConversationsPage() {
  const { canEdit, confirm, toast } = useConsole();
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState<ConversationFilters>({ offset: 0, limit: PAGE_SIZE });
  const [page, setPage] = useState<{ conversations: ConversationSummary[]; total: number } | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ConversationMessage[] | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [openSource, setOpenSource] = useState<{ index: number; n: number } | null>(null);
  const [exporting, setExporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Typing in the search box waits a moment before asking the server.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((current) => (current.q === query ? current : { ...current, q: query, offset: 0 }));
    }, 300);
    return () => clearTimeout(timer);
  }, [query]);

  const load = useCallback(async () => {
    setLoadError(null);
    setLoading(true);
    try {
      const result = await listConversations(filters);
      setPage({ conversations: result.conversations, total: result.total });
      setSelected(new Set());
      // On wide screens, open the newest one so the right side is never blank.
      if (result.conversations.length && window.matchMedia('(min-width: 900px)').matches) {
        setOpenId((id) => (id && result.conversations.some((c) => c.id === id) ? id : result.conversations[0].id));
      }
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) setLoadError((error as Error).message);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    void load();
  }, [load]);

  const openConversation = useCallback(async (id: string) => {
    setMessages(null);
    setDetailError(null);
    setOpenSource(null);
    try {
      setMessages(await getConversation(id));
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) setDetailError((error as Error).message);
    }
  }, []);

  useEffect(() => {
    if (openId) void openConversation(openId);
  }, [openId, openConversation]);

  const change = (patch: Partial<ConversationFilters>) => setFilters((current) => ({ ...current, ...patch, offset: 0 }));
  const filtered = Boolean(filters.q || filters.source || filters.unansweredOnly || filters.days);
  const shown = page?.conversations.filter((c) => !hidden.has(c.id)) ?? [];
  const open = shown.find((c) => c.id === openId);
  const offset = filters.offset ?? 0;
  // Rows waiting to be deleted (Undo still on screen) don't count.
  const total = Math.max(0, (page?.total ?? 0) - (page?.conversations.length ?? 0) + shown.length);

  function toggle(id: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function removeSelected() {
    const ids = [...selected];
    const ok = await confirm({
      title: `Delete ${plural(ids.length, 'conversation')}?`,
      body: 'They are removed from this log and from exports. You can undo this for a few seconds.',
      confirmLabel: 'Delete',
      danger: true,
    });
    if (!ok) return;
    setHidden((current) => new Set([...current, ...ids]));
    setSelected(new Set());
    if (openId && ids.includes(openId)) setOpenId(null);
    const unhide = () => setHidden((current) => new Set([...current].filter((id) => !ids.includes(id))));
    toast({
      message: `Deleted ${plural(ids.length, 'conversation')}.`,
      actionLabel: 'Undo',
      onAction: unhide,
      onExpire: () => {
        deleteConversations(ids)
          .then(() => load())
          .catch((err: Error) => setNotice(`The conversations were not deleted. ${err.message}`))
          .finally(unhide);
      },
    });
  }

  async function exportCsv() {
    setExporting(true);
    setNotice(null);
    try {
      await downloadConversationsCsv(filters);
    } catch (err) {
      setNotice(`The export did not download. ${(err as Error).message}`);
    } finally {
      setExporting(false);
    }
  }

  const allOnPage = shown.length > 0 && shown.every((c) => selected.has(c.id));

  return (
    <>
      <h1>Conversations</h1>
      <p className="lede">What visitors asked and what the bot answered. Questions it couldn&apos;t answer are marked.</p>

      <div className="convo-toolbar">
        <label className="search-field">
          <span className="sr-only">Search questions and answers</span>
          <input
            type="search"
            placeholder="Search questions and answers"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <div className="segmented" role="group" aria-label="Who asked">
          {(
            [
              [undefined, 'All'],
              ['visitor', 'Visitors'],
              ['test', 'Test'],
            ] as const
          ).map(([value, label]) => (
            <button
              key={label}
              type="button"
              aria-pressed={filters.source === value}
              onClick={() => change({ source: value })}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(filters.unansweredOnly)}
            onChange={(event) => change({ unansweredOnly: event.target.checked })}
          />
          Unanswered only
        </label>
        <label className="select-field">
          <span className="sr-only">When</span>
          <select
            value={filters.days ?? 0}
            onChange={(event) => change({ days: Number(event.target.value) || undefined })}
          >
            <option value={0}>Any time</option>
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
          </select>
        </label>
        <button type="button" className="button quiet" disabled={exporting || total === 0} onClick={() => void exportCsv()}>
          {exporting ? 'Exporting…' : 'Export CSV'}
        </button>
      </div>

      {notice && (
        <p className="notice error" role="alert">
          {notice}
        </p>
      )}

      {loadError ? (
        <ErrorState message={loadError} onRetry={() => void load()} />
      ) : !page ? (
        <Loader label="Loading conversations" />
      ) : total === 0 && !filtered ? (
        <EmptyState
          title="No conversations yet"
          action={
            <Link className="button" href="/">
              Try the chat test
            </Link>
          }
        >
          Questions asked in the widget or the chat test show here, newest first.
        </EmptyState>
      ) : (
        <div className="convo-layout" data-view={openId ? 'detail' : 'list'}>
          <div className="panel convo-list-panel" aria-busy={loading}>
            <div className="convo-list-head">
              {canEdit && shown.length > 0 && (
                <label className="check">
                  <input
                    type="checkbox"
                    checked={allOnPage}
                    onChange={() => setSelected(allOnPage ? new Set() : new Set(shown.map((c) => c.id)))}
                  />
                  <span className="sr-only">Select all on this page</span>
                </label>
              )}
              <span className="convo-count">
                {total === 0
                  ? 'No conversations match'
                  : shown.length === 0
                    ? `None left on this page, ${total} in all`
                    : `${offset + 1}–${offset + shown.length} of ${total}`}
              </span>
              {canEdit && selected.size > 0 && (
                <button type="button" className="link-button danger" onClick={() => void removeSelected()}>
                  Delete {selected.size}
                </button>
              )}
            </div>
            {total === 0 ? (
              <p className="source-hint convo-none">
                Nothing matches these filters.{' '}
                <button
                  type="button"
                  className="link-button"
                  onClick={() => {
                    setQuery('');
                    setFilters({ offset: 0, limit: PAGE_SIZE });
                  }}
                >
                  Clear filters
                </button>
              </p>
            ) : (
              <ul className="convo-list" aria-label="Conversations">
                {shown.map((c) => (
                  <li key={c.id} className="convo-row">
                    {canEdit && (
                      <label className="check convo-check">
                        <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggle(c.id)} />
                        <span className="sr-only">Select {c.firstQuestion}</span>
                      </label>
                    )}
                    <button
                      type="button"
                      className="convo-item"
                      aria-current={c.id === openId ? 'true' : undefined}
                      onClick={() => setOpenId(c.id)}
                    >
                      <span className="convo-question">{c.firstQuestion}</span>
                      <span className="convo-meta">
                        <SourcePill source={c.source} />
                        <time dateTime={c.lastAt}>{formatWhen(c.lastAt)}</time>
                        <span>{plural(c.turnCount, 'question')}</span>
                        {c.unansweredCount > 0 && <span className="tag warn">{c.unansweredCount} not answered</span>}
                        {c.notHelpfulCount > 0 && <span className="tag warn">{c.notHelpfulCount} not helpful</span>}
                        {c.handoff && <span className="tag info">Wants a person</span>}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {total > PAGE_SIZE && (
              <div className="pager">
                <button
                  type="button"
                  className="button quiet small"
                  disabled={offset === 0 || loading}
                  onClick={() => setFilters((f) => ({ ...f, offset: Math.max(0, offset - PAGE_SIZE) }))}
                >
                  Newer
                </button>
                <button
                  type="button"
                  className="button quiet small"
                  disabled={offset + PAGE_SIZE >= total || loading}
                  onClick={() => setFilters((f) => ({ ...f, offset: offset + PAGE_SIZE }))}
                >
                  Older
                </button>
              </div>
            )}
          </div>

          <section className="panel convo-detail" aria-label="Conversation">
            {open && (
              <div className="convo-detail-head">
                <button type="button" className="link-button back" onClick={() => setOpenId(null)}>
                  Back to all conversations
                </button>
                <p>
                  <SourcePill source={open.source} />
                  <span>
                    Started <time dateTime={open.startedAt}>{whenPhrase(open.startedAt)}</time>,{' '}
                    {plural(open.turnCount, 'question')}
                  </span>
                </p>
              </div>
            )}
            {detailError ? (
              <ErrorState message={detailError} onRetry={() => openId && void openConversation(openId)} />
            ) : !openId || !open ? (
              <p className="source-hint">Choose a conversation to read it.</p>
            ) : !messages ? (
              <Loader label="Loading conversation" />
            ) : (
              <ol className="transcript">
                {messages.map((m, index) => {
                  const source = openSource?.index === index ? m.sources.find((s) => s.n === openSource.n) : undefined;
                  return (
                    <li key={m.id ?? index}>
                      <p className="message user">{m.question}</p>
                      <div className="message assistant">
                        <MarkdownAnswer
                          text={m.answer}
                          selected={source?.n}
                          onCite={
                            m.sources.length
                              ? (n) => setOpenSource(openSource?.index === index && openSource.n === n ? null : { index, n })
                              : undefined
                          }
                        />
                        {source && (
                          <div className="convo-source">
                            <p className="source-file">
                              {source.filename}, page {source.page}
                            </p>
                            <SourceQuote source={source} answer={m.answer} />
                            <p className="source-hint">The passage as it was when this answer was given.</p>
                          </div>
                        )}
                        <span className="meta">
                          {m.found ? (
                            <span className="tag ok">Answered from {plural(m.sourceCount, 'passage')}</span>
                          ) : (
                            <span className="tag warn">No matching passage</span>
                          )}
                          {m.feedback === 'up' && <span className="tag ok">Helpful</span>}
                          {m.feedback === 'down' && <span className="tag warn">Not helpful</span>}{' '}
                          <time dateTime={m.askedAt}>{formatWhen(m.askedAt)}</time>
                        </span>
                        {m.handoff && (
                          <p className="handoff-note">
                            Asked for a person. Reply to <a href={`mailto:${m.handoff.email}`}>{m.handoff.email}</a>
                            {m.handoff.note && <>: “{m.handoff.note}”</>}
                          </p>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}
          </section>
        </div>
      )}
    </>
  );
}
