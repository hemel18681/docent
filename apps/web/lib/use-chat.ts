'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { ChatSource, Feedback, HistoryTurn, sendFeedback, streamChat } from './api';

export interface Turn {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  sources: ChatSource[];
  /** True from sending until the answer is complete. */
  pending?: boolean;
  /** True once sources arrived, until the first word of the answer. */
  searching?: boolean;
  found?: boolean;
  cited?: number[];
  /** The bot had no ready documents, so the answer says to add some first. */
  noDocuments?: boolean;
  /** The saved answer's ids, for thumbs up/down and "ask a person". */
  conversationId?: string;
  turnId?: string | null;
  feedback?: Feedback | null;
  error?: string;
}

/**
 * The conversation logic shared by the console's chat test and the website widget:
 * sends a question with recent history, then fills in the answer as it streams.
 */
export function useChat(options: { source?: 'test' } = {}) {
  const source = options.source;
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const conversationId = useRef<string | undefined>(undefined);
  const abortRef = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const turnsRef = useRef<Turn[]>([]);
  turnsRef.current = turns;

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (text: string) => {
      const message = text.trim();
      if (!message || abortRef.current) return;

      const history: HistoryTurn[] = turnsRef.current
        .filter((turn) => !turn.error && !turn.pending)
        .slice(-6)
        .map((turn) => ({ role: turn.role, content: turn.text }));

      const answerId = nextId.current + 1;
      nextId.current += 2;
      setTurns((current) => [
        ...current,
        { id: answerId - 1, role: 'user', text: message, sources: [] },
        { id: answerId, role: 'assistant', text: '', sources: [], pending: true, searching: true },
      ]);
      setBusy(true);

      const update = (patch: (turn: Turn) => Partial<Turn>) =>
        setTurns((current) => current.map((turn) => (turn.id === answerId ? { ...turn, ...patch(turn) } : turn)));

      const controller = new AbortController();
      abortRef.current = controller;
      try {
        await streamChat(
          { message, conversationId: conversationId.current, history, source },
          (event) => {
            if (event.type === 'sources') update(() => ({ sources: event.sources }));
            if (event.type === 'token') update((turn) => ({ text: turn.text + event.text, searching: false }));
            if (event.type === 'error') update(() => ({ error: event.message, pending: false, searching: false }));
            if (event.type === 'done') {
              conversationId.current = event.conversationId;
              update(() => ({
                pending: false,
                searching: false,
                found: event.found,
                cited: event.cited,
                noDocuments: event.noDocuments,
                conversationId: event.conversationId,
                turnId: event.turnId,
              }));
            }
          },
          controller.signal,
        );
      } catch (error) {
        update(() => ({ error: (error as Error).message }));
      } finally {
        update(() => ({ pending: false, searching: false }));
        if (abortRef.current === controller) abortRef.current = null;
        setBusy(false);
      }
    },
    [source],
  );

  /** Thumbs up or down; pressing the same one again takes it back. Shows at once, then saves. */
  const rate = useCallback(async (id: number, value: Feedback) => {
    const turn = turnsRef.current.find((t) => t.id === id);
    if (!turn?.conversationId || !turn.turnId) return;
    const next = turn.feedback === value ? null : value;
    setTurns((current) => current.map((t) => (t.id === id ? { ...t, feedback: next } : t)));
    try {
      await sendFeedback(turn.conversationId, turn.turnId, next);
    } catch {
      setTurns((current) => current.map((t) => (t.id === id ? { ...t, feedback: turn.feedback } : t)));
    }
  }, []);

  const startOver = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    conversationId.current = undefined;
    setTurns([]);
    setBusy(false);
  }, []);

  return { turns, busy, send, startOver, rate };
}
