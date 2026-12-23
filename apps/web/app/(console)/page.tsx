'use client';

import Link from 'next/link';
import { FormEvent, KeyboardEvent, useEffect, useRef, useState } from 'react';
import { AnswerText, SourceQuote } from '@/components/answer';
import { useConsole } from '@/components/console-context';
import { Thumbs } from '@/components/thumbs';
import { ChatSource } from '@/lib/api';
import { initial } from '@/lib/format';
import { NARROW_QUERY, nextOpenState } from '@/lib/layout';
import { answerMeta, citedSources, matchLabel } from '@/lib/passage';

export default function ChatTestPage() {
  // The conversation lives in the console layout, so it is still here after visiting another page.
  const { chat, bot } = useConsole();
  const { turns, busy, send, startOver, rate } = chat;
  const [draft, setDraft] = useState('');
  const [selected, setSelected] = useState<{ turnId: number; n: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Below 900 px the source panel is a sheet that slides up when a citation is tapped.
  const [sheetOpen, setSheetOpen] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const sourcesRef = useRef<HTMLElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns]);

  useEffect(() => {
    if (!sheetOpen) return;
    const narrow = window.matchMedia(NARROW_QUERY);
    if (narrow.matches) closeRef.current?.focus();
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (event.key === 'Escape') setSheetOpen((open) => nextOpenState(open, 'escape'));
    };
    const onChange = () => {
      if (!narrow.matches) setSheetOpen((open) => nextOpenState(open, 'became-wide'));
    };
    window.addEventListener('keydown', onKey);
    narrow.addEventListener('change', onChange);
    return () => {
      window.removeEventListener('keydown', onKey);
      narrow.removeEventListener('change', onChange);
    };
  }, [sheetOpen]);

  // Bring the highlighted sentence into view, so on a phone the sheet doesn't open on the top of a long passage.
  useEffect(() => {
    const panel = sourcesRef.current;
    const mark = panel?.querySelector('mark');
    if (!panel || !(mark instanceof HTMLElement)) return;
    const frame = requestAnimationFrame(() => {
      if (panel.scrollHeight <= panel.clientHeight) return;
      const top = mark.getBoundingClientRect().top - panel.getBoundingClientRect().top + panel.scrollTop;
      panel.scrollTo({ top: Math.max(0, top - panel.clientHeight / 3) });
    });
    return () => cancelAnimationFrame(frame);
  }, [sheetOpen, selected, turns.length]);

  function showSource(turnId: number, n: number) {
    setSelected({ turnId, n });
    setSheetOpen(true);
  }

  // Only the passages the answer cited are shown; found-but-unused ones would only confuse.
  const lastAssistant = [...turns]
    .reverse()
    .find((turn) => turn.role === 'assistant' && !turn.pending && citedSources(turn.sources, turn.cited).length > 0);
  const panelTurn = turns.find((turn) => turn.id === selected?.turnId) ?? lastAssistant;
  const panelSources: ChatSource[] = panelTurn ? citedSources(panelTurn.sources, panelTurn.cited) : [];
  const panelN = selected && selected.turnId === panelTurn?.id ? selected.n : panelSources[0]?.n;
  const panelSource = panelSources.find((source) => source.n === panelN) ?? panelSources[0];
  const panelIndex = panelSource ? panelSources.indexOf(panelSource) + 1 : 0;

  function ask(text: string) {
    if (!text.trim() || busy) return;
    setSelected(null);
    setDraft('');
    void send(text);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    ask(draft);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      ask(draft);
    }
  }

  function reset() {
    startOver();
    setSelected(null);
    setSheetOpen(false);
  }

  const suggestions = bot?.suggestedQuestions ?? [];
  const avatar = (
    <span className="avatar" style={{ background: bot?.accentColor ?? 'var(--action)' }} aria-hidden="true">
      {initial(bot?.name ?? 'Docent')}
    </span>
  );

  return (
    <>
      <h1>Chat test</h1>
      <p className="lede">Try the bot the way a visitor will see it. Each number opens the passage it came from.</p>

      <div className="chat-layout">
        <section className="panel chat" aria-label="Conversation">
          <div className="messages" ref={listRef} aria-live="polite">
            {turns.length === 0 && (
              <div className="empty-chat">
                {avatar}
                <p>{bot?.welcomeMessage || 'Ask a question a customer would ask. Answers come only from your documents.'}</p>
                {suggestions.length === 0 && (
                  <p className="source-hint">
                    Add suggested questions in <Link href="/settings">Branding and embed</Link> to show them here and
                    in the widget.
                  </p>
                )}
              </div>
            )}

            {turns.map((turn) =>
              turn.role === 'user' ? (
                <div key={turn.id} className="message user">
                  {turn.text}
                </div>
              ) : (
                <div key={turn.id} className="message assistant">
                  {avatar}
                  <div>
                    <AnswerText
                      turn={turn}
                      selected={panelTurn?.id === turn.id ? panelSource?.n : undefined}
                      onCite={(n) => showSource(turn.id, n)}
                    />
                    {!turn.pending && !turn.error && turn.found === true && turn.cited && (
                      <span className="meta">{answerMeta(turn.sources, turn.cited)}</span>
                    )}
                    {!turn.pending && !turn.error && turn.noDocuments && (
                      <span className="meta">
                        The bot has no documents yet. <Link href="/documents">Add documents</Link> so it can answer.
                      </span>
                    )}
                    {!turn.pending && !turn.error && turn.found === false && !turn.noDocuments && (
                      <span className="meta">No matching passage. Logged as an unanswered question.</span>
                    )}
                    {!turn.pending && !turn.error && turn.turnId && (
                      <Thumbs value={turn.feedback ?? null} onRate={(value) => rate(turn.id, value)} />
                    )}
                  </div>
                </div>
              ),
            )}
          </div>

          {/* Like the widget, suggestions show until the first question. */}
          {turns.length === 0 && suggestions.length > 0 && (
            <div className="suggestions" aria-label="Suggested questions">
              {suggestions.map((suggestion) => (
                <button key={suggestion} type="button" className="chip" disabled={busy} onClick={() => ask(suggestion)}>
                  {suggestion}
                </button>
              ))}
            </div>
          )}

          <form className="composer" onSubmit={onSubmit}>
            <label htmlFor="question" className="sr-only">
              Your question
            </label>
            <textarea
              id="question"
              rows={1}
              value={draft}
              placeholder="Ask a question"
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={onKeyDown}
              maxLength={2000}
            />
            <button className="button" type="submit" disabled={busy || !draft.trim()}>
              Ask
            </button>
            {turns.length > 0 && (
              <button className="button quiet" type="button" onClick={reset}>
                Start over
              </button>
            )}
          </form>
        </section>

        {sheetOpen && <div className="sheet-backdrop" aria-hidden="true" onClick={() => setSheetOpen(false)} />}
        <aside ref={sourcesRef} className="panel sources" aria-label="Sources" data-open={sheetOpen}>
          <div className="sources-head">
            <h2>
              {panelTurn && panelSource
                ? panelSources.length > 1
                  ? `Source ${panelSource.n} (${panelIndex} of ${panelSources.length} used)`
                  : `Source ${panelSource.n}`
                : 'Where the answer came from'}
            </h2>
            <button ref={closeRef} type="button" className="button quiet sheet-close" onClick={() => setSheetOpen(false)}>
              Close
            </button>
          </div>
          {panelTurn && panelSource ? (
            <>
              <div className="source-tabs" role="group" aria-label="Sources for this answer">
                {panelSources.map((source) => (
                  <button
                    key={source.chunkId}
                    type="button"
                    className="source-tab"
                    aria-label={`Source ${source.n}`}
                    aria-pressed={source.n === panelSource.n}
                    onClick={() => setSelected({ turnId: panelTurn.id, n: source.n })}
                  >
                    {source.n}
                  </button>
                ))}
              </div>
              <p className="source-file">{panelSource.filename}</p>
              <p className="source-where">Page {panelSource.page}</p>
              <SourceQuote source={panelSource} answer={panelTurn.text} />
              <p className="source-match">
                {matchLabel(panelSource.foundBy)} Highlighted text is what the answer used.
              </p>
              <Link
                className="button quiet"
                href={`/documents/${panelSource.documentId}?passage=${encodeURIComponent(panelSource.chunkId)}`}
              >
                Open in Documents
              </Link>
            </>
          ) : (
            <p className="source-hint">The passages used for an answer show here, so you can check every claim.</p>
          )}
        </aside>
      </div>
    </>
  );
}
