'use client';

import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  DocumentRecord,
  getWidgetConfig,
  listDocuments,
  Me,
  PublicBotSettings,
  UnansweredQuestion,
} from '@/lib/api';
import { canEdit } from '@/lib/roles';
import { useChat } from '@/lib/use-chat';
import { ConfirmDialog, ConfirmRequest } from './confirm-dialog';
import { Toast, ToastRequest } from './toast';

type Chat = ReturnType<typeof useChat>;

interface ConsoleState {
  me: Me;
  /** No ADMIN_TOKEN on the API: the console is open to anyone who can reach it. */
  open: boolean;
  /** Owners and editors can change things; viewers can only look. */
  canEdit: boolean;

  /** The bot's name and colour, for the side bar card. */
  bot: PublicBotSettings | null;
  reloadBot: () => Promise<void>;

  /** One shared copy of the documents list, read once and refreshed after each change. */
  documents: DocumentRecord[];
  unanswered: UnansweredQuestion[];
  documentsLoaded: boolean;
  documentsError: string | null;
  reloadDocuments: () => Promise<void>;

  /** The chat test keeps its conversation while you visit other pages. */
  chat: Chat;

  /** A designed confirm box. Resolves true when the person confirms. */
  confirm: (request: ConfirmRequest) => Promise<boolean>;
  /** A short message at the bottom of the screen, with an optional action such as Undo. */
  toast: (request: ToastRequest) => void;

  /**
   * A page with unsaved changes sets a message here; the menu then asks before leaving.
   * Pass null once the changes are saved or thrown away.
   */
  setLeaveWarning: (message: string | null) => void;
  /** Asks before leaving when a page has unsaved changes. Resolves true when it is fine to go. */
  okToLeave: () => Promise<boolean>;
}

const ConsoleContext = createContext<ConsoleState | null>(null);

export function useConsole(): ConsoleState {
  const value = useContext(ConsoleContext);
  if (!value) throw new Error('useConsole must be used inside the console layout');
  return value;
}

export function ConsoleProvider({ me, open, children }: { me: Me; open: boolean; children: ReactNode }) {
  const [bot, setBot] = useState<PublicBotSettings | null>(null);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [unanswered, setUnanswered] = useState<UnansweredQuestion[]>([]);
  const [documentsLoaded, setDocumentsLoaded] = useState(false);
  const [documentsError, setDocumentsError] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{ request: ConfirmRequest; resolve: (ok: boolean) => void } | null>(
    null,
  );
  const [toastState, setToastState] = useState<{ key: number; request: ToastRequest } | null>(null);
  const leaveWarning = useRef<string | null>(null);
  const toastKey = useRef(0);
  const chat = useChat({ source: 'test' });

  const reloadBot = useCallback(async () => {
    try {
      setBot(await getWidgetConfig());
    } catch {
      // The card stays as it was; the page itself shows the error.
    }
  }, []);

  // Several pages can ask at once (the card, the documents page, polling): share one request.
  const inFlight = useRef<Promise<void> | null>(null);
  const reloadDocuments = useCallback(() => {
    if (inFlight.current) return inFlight.current;
    inFlight.current = (async () => {
      try {
        const data = await listDocuments();
        setDocuments(data.documents);
        setUnanswered(data.unanswered);
        setDocumentsError(null);
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) setDocumentsError((error as Error).message);
      } finally {
        setDocumentsLoaded(true);
        inFlight.current = null;
      }
    })();
    return inFlight.current;
  }, []);

  useEffect(() => {
    void reloadBot();
    void reloadDocuments();
  }, [reloadBot, reloadDocuments]);

  const confirm = useCallback(
    (request: ConfirmRequest) => new Promise<boolean>((resolve) => setConfirmState({ request, resolve })),
    [],
  );

  // The message on screen. When a new one replaces it, or the tab closes, its Undo can no
  // longer be pressed, so the change it held back (such as a removal) goes ahead now.
  const currentToast = useRef<ToastRequest | null>(null);
  const toast = useCallback((request: ToastRequest) => {
    const previous = currentToast.current;
    currentToast.current = request;
    previous?.onExpire?.();
    toastKey.current += 1;
    setToastState({ key: toastKey.current, request });
  }, []);
  const toastDone = useCallback(() => {
    currentToast.current = null;
    setToastState(null);
  }, []);
  useEffect(() => {
    const flush = () => {
      const pending = currentToast.current;
      currentToast.current = null;
      pending?.onExpire?.();
    };
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, []);

  const setLeaveWarning = useCallback((message: string | null) => {
    leaveWarning.current = message;
  }, []);

  const okToLeave = useCallback(async () => {
    if (!leaveWarning.current) return true;
    const ok = await confirm({
      title: 'Leave without saving?',
      body: leaveWarning.current,
      confirmLabel: 'Leave without saving',
      cancelLabel: 'Stay on this page',
      danger: true,
    });
    if (ok) leaveWarning.current = null;
    return ok;
  }, [confirm]);

  const value = useMemo<ConsoleState>(
    () => ({
      me,
      open,
      canEdit: canEdit(me.role),
      bot,
      reloadBot,
      documents,
      unanswered,
      documentsLoaded,
      documentsError,
      reloadDocuments,
      chat,
      confirm,
      toast,
      setLeaveWarning,
      okToLeave,
    }),
    [
      me,
      open,
      bot,
      reloadBot,
      documents,
      unanswered,
      documentsLoaded,
      documentsError,
      reloadDocuments,
      chat,
      confirm,
      toast,
      setLeaveWarning,
      okToLeave,
    ],
  );

  return (
    <ConsoleContext.Provider value={value}>
      {children}
      {confirmState && (
        <ConfirmDialog
          {...confirmState.request}
          onClose={(ok) => {
            confirmState.resolve(ok);
            setConfirmState(null);
          }}
        />
      )}
      {toastState && <Toast key={toastState.key} {...toastState.request} onDone={toastDone} />}
    </ConsoleContext.Provider>
  );
}
