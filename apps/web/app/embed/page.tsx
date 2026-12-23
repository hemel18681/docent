'use client';

import { FormEvent, useEffect, useRef, useState } from 'react';
import { AnswerText, SourceQuote } from '@/components/answer';
import { Loader } from '@/components/loader';
import { Thumbs } from '@/components/thumbs';
import { ApiError, askForPerson, ChatSource, getWidgetConfig, PublicBotSettings } from '@/lib/api';
import { initial } from '@/lib/format';
import { citedSources } from '@/lib/passage';
import { Turn, useChat } from '@/lib/use-chat';

/** The visitor's "ask a person" form, under one answer. */
function HandoffForm({ turn, onDone }: { turn: Turn; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [error, setError] = useState('');
  const emailRef = useRef<HTMLInputElement>(null);
  const formRef = useRef<HTMLFormElement>(null);

  // The form opens under the answer, often below the fold of the small widget.
  useEffect(() => {
    formRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    emailRef.current?.focus({ preventScroll: true });
  }, []);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!turn.conversationId || !turn.turnId) return;
    setState('sending');
    setError('');
    try {
      await askForPerson(turn.conversationId, turn.turnId, email.trim(), note.trim());
      setState('sent');
    } catch (err) {
      setState('idle');
      setError(err instanceof ApiError && err.status === 400 ? err.message : 'That did not send. Please try again.');
    }
  }

  if (state === 'sent') {
    return (
      <p className="handoff-sent" role="status">
        Thanks. Someone from the team will email you at {email.trim()}.
      </p>
    );
  }
  return (
    <form ref={formRef} className="handoff" onSubmit={onSubmit}>
      <p className="handoff-intro">Leave your email and someone from the team will reply.</p>
      <label htmlFor={`handoff-email-${turn.id}`}>Your email</label>
      <input
        ref={emailRef}
        id={`handoff-email-${turn.id}`}
        type="email"
        required
        autoComplete="email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />
      <label htmlFor={`handoff-note-${turn.id}`}>Anything to add? (optional)</label>
      <textarea id={`handoff-note-${turn.id}`} rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <div className="handoff-actions">
        <button type="submit" className="widget-button" disabled={state === 'sending' || !email.trim()}>
          {state === 'sending' ? 'Sending…' : 'Send to the team'}
        </button>
        <button type="button" className="widget-link" onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

/**
 * The chat a visitor sees on the client's website. widget.js opens this page in
 * an iframe; proxy.ts allows that only on the websites listed in Branding and embed.
 */
export default function EmbedPage() {
  const { turns, busy, send, rate } = useChat();
  const [handoffFor, setHandoffFor] = useState<number | null>(null);
  // Opened straight in a tab (not inside a website), Close has no page to tell, so it folds the chat away here.
  const [closed, setClosed] = useState(false);
  const [bot, setBot] = useState<PublicBotSettings | null>(null);
  const [failed, setFailed] = useState('');
  const [draft, setDraft] = useState('');
  const [slow, setSlow] = useState(false);
  const [open, setOpen] = useState<{ turnId: number; n: number } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // Free API hosts sleep when idle; after 3 seconds, say why the first load is slow.
  useEffect(() => {
    const timer = setTimeout(() => setSlow(true), 3000);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    getWidgetConfig()
      .then((config) => {
        setBot(config);
        // Tell the page around us the colour and name, for the launcher button.
        window.parent?.postMessage(
          { type: 'docent:ready', accentColor: config.accentColor, name: config.name },
          '*',
        );
      })
      .catch(() => setFailed('The assistant is not available right now. Please try again later.'));
  }, []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [turns, open]);

  function ask(text: string) {
    if (!text.trim() || busy) return;
    setOpen(null);
    setDraft('');
    void send(text);
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    ask(draft);
  }

  function close() {
    if (window.parent && window.parent !== window) window.parent.postMessage({ type: 'docent:close' }, '*');
    else setClosed(true);
  }

  if (failed) {
    return (
      <div className="widget">
        <p className="notice error widget-failed">{failed}</p>
      </div>
    );
  }
  if (!bot) {
    return (
      <div className="widget">
        <Loader label={slow ? 'Waking up the assistant. The first visit after a quiet spell can take up to a minute.' : 'Opening chat'} />
      </div>
    );
  }

  const openTurn = turns.find((t) => t.id === open?.turnId);
  const openSource: ChatSource | undefined = openTurn ? citedSources<ChatSource>(openTurn.sources, openTurn.cited).find((s) => s.n === open?.n) : undefined;

  if (closed) {
    return (
      <div className="widget widget-closed" style={{ ['--accent' as string]: bot.accentColor }}>
        <p>The chat is closed.</p>
        <button type="button" className="widget-button" onClick={() => setClosed(false)}>
          Open the chat again
        </button>
      </div>
    );
  }

  return (
    <div className="widget" style={{ ['--accent' as string]: bot.accentColor }}>
      <header className="widget-head">
        <span className="avatar">{initial(bot.name)}</span>
        <div>
          <strong>{bot.name}</strong>
          <span>Answers from our own documents</span>
        </div>
        <button type="button" className="widget-close" aria-label="Close chat" onClick={close}>
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
          </svg>
        </button>
      </header>

      <div className="widget-messages" ref={listRef} aria-live="polite">
        <p className="message assistant welcome">{bot.welcomeMessage}</p>
        {turns.map((turn) =>
          turn.role === 'user' ? (
            <p key={turn.id} className="message user">
              {turn.text}
            </p>
          ) : (
            <div key={turn.id} className="message assistant">
              <AnswerText
                turn={turn}
                selected={open?.turnId === turn.id ? open.n : undefined}
                onCite={(n) => setOpen(open?.turnId === turn.id && open.n === n ? null : { turnId: turn.id, n })}
              />
              {!turn.pending && !turn.error && turn.found && !(openTurn?.id === turn.id && openSource) && (
                <span className="meta">Tap a number to see where the answer came from</span>
              )}
              {openTurn?.id === turn.id && openSource && (
                <div className="widget-quote">
                  <span className="widget-quote-where">
                    {openSource.filename}, page {openSource.page}
                  </span>
                  <SourceQuote source={openSource} answer={turn.text} />
                </div>
              )}
              {!turn.pending && !turn.error && turn.turnId && (
                <div className="widget-answer-tools">
                  <Thumbs value={turn.feedback ?? null} onRate={(value) => rate(turn.id, value)} />
                  {handoffFor !== turn.id && (
                    <button type="button" className="widget-link" onClick={() => setHandoffFor(turn.id)}>
                      {turn.found === false ? 'Ask a person instead' : 'Ask a person'}
                    </button>
                  )}
                </div>
              )}
              {handoffFor === turn.id && <HandoffForm turn={turn} onDone={() => setHandoffFor(null)} />}
            </div>
          ),
        )}
      </div>

      {turns.length === 0 && bot.suggestedQuestions.length > 0 && (
        <div className="suggestions widget-chips">
          {bot.suggestedQuestions.map((q) => (
            <button key={q} type="button" className="chip" onClick={() => ask(q)}>
              {q}
            </button>
          ))}
        </div>
      )}

      <form className="widget-composer" onSubmit={onSubmit}>
        <label htmlFor="widget-question" className="sr-only">
          Your question
        </label>
        <input
          id="widget-question"
          value={draft}
          placeholder="Ask a question"
          maxLength={2000}
          autoComplete="off"
          onChange={(e) => setDraft(e.target.value)}
        />
        <button type="submit" className="widget-send" disabled={busy || !draft.trim()} aria-label="Send">
          <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 12h14M13 6l6 6-6 6" stroke="currentColor" strokeWidth="2" fill="none" strokeLinecap="round" />
          </svg>
        </button>
      </form>
      <p className="widget-disclaimer">
        Answers come from {bot.name}&apos;s documents and can be wrong. Check important details with the team.
      </p>
    </div>
  );
}
