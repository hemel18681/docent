'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { DragEvent, Suspense, useEffect, useRef, useState } from 'react';
import { useConsole } from '@/components/console-context';
import { Loader } from '@/components/loader';
import { ErrorState } from '@/components/states';
import { ApiError, deleteDocument, DocumentRecord, DuplicateChoice, reindexDocument, uploadDocument } from '@/lib/api';
import { askedLine, fileKind, formatSize, formatWhen, plural, uploadProblem } from '@/lib/format';

const ACCEPT = '.pdf,.docx,.md,.markdown,.txt';
const STATUS_LABEL: Record<DocumentRecord['status'], string> = {
  queued: 'Waiting',
  processing: 'Reading',
  ready: 'Ready',
  failed: 'Needs attention',
};

/** One file on its way up, shown in the list under the drop area. */
interface UploadItem {
  key: number;
  file: File;
  state: 'waiting' | 'uploading' | 'done' | 'failed' | 'duplicate';
  progress: number;
  message?: string;
  /** For a failed file being replaced: the old row to remove once the new file is in. */
  replaces?: DocumentRecord;
}

export default function DocumentsPage() {
  // useSearchParams needs a Suspense boundary so the page can still be built ahead of time.
  return (
    <Suspense fallback={<Loader label="Loading documents" />}>
      <Documents />
    </Suspense>
  );
}

function Documents() {
  const highlight = useSearchParams().get('doc');
  const {
    documents,
    unanswered,
    documentsLoaded: loaded,
    documentsError: loadError,
    reloadDocuments,
    canEdit,
    confirm,
    toast,
  } = useConsole();
  const [error, setError] = useState<string | null>(null);
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  // Rows removed but still inside their 8 seconds of Undo.
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [reindexing, setReindexing] = useState<Set<string>>(new Set());
  const inputRef = useRef<HTMLInputElement>(null);
  const replaceRef = useRef<HTMLInputElement>(null);
  const replacing = useRef<DocumentRecord | null>(null);
  const nextKey = useRef(1);
  const running = useRef(false);
  const queue = useRef<UploadItem[]>([]);

  // Poll while anything is still being read, so statuses update without a reload.
  const working = documents.some((doc) => doc.status === 'queued' || doc.status === 'processing');
  useEffect(() => {
    if (!working) return;
    const timer = setInterval(() => void reloadDocuments(), 1500);
    return () => clearInterval(timer);
  }, [working, reloadDocuments]);

  // A re-indexed file is "Reading again" until its status settles.
  useEffect(() => {
    if (reindexing.size === 0) return;
    const settled = [...reindexing].filter((id) => {
      const doc = documents.find((d) => d.id === id);
      return !doc || doc.status === 'ready' || doc.status === 'failed';
    });
    if (settled.length === 0 || working) return;
    setReindexing((current) => new Set([...current].filter((id) => !settled.includes(id))));
    for (const id of settled) {
      const doc = documents.find((d) => d.id === id);
      if (doc?.status === 'ready') toast({ message: `${doc.filename} was read again. ${plural(doc.chunkCount, 'passage')} ${doc.chunkCount === 1 ? 'is' : 'are'} ready.`, duration: 5000 });
    }
  }, [documents, reindexing, working, toast]);

  // "Open in Documents" brings the person to that file's row.
  useEffect(() => {
    if (highlight && loaded) document.getElementById(`doc-${highlight}`)?.scrollIntoView({ block: 'center' });
  }, [highlight, loaded]);

  function patch(key: number, change: Partial<UploadItem>) {
    setUploads((current) => current.map((item) => (item.key === key ? { ...item, ...change } : item)));
  }

  /** Sends the queued files one at a time, so each has its own progress and its own result. */
  async function drain() {
    if (running.current) return;
    running.current = true;
    while (queue.current.length > 0) {
      const item = queue.current.shift()!;
      await send(item, item.replaces ? 'keep' : 'ask');
    }
    running.current = false;
  }

  async function send(item: UploadItem, onDuplicate: DuplicateChoice) {
    patch(item.key, { state: 'uploading', progress: 0, message: undefined });
    try {
      await uploadDocument(item.file, { onDuplicate, onProgress: (progress) => patch(item.key, { progress }) });
      if (item.replaces) await deleteDocument(item.replaces.id);
      patch(item.key, { state: 'done', progress: 1 });
      // Finished files leave the list after a moment; the table shows them from here.
      setTimeout(() => setUploads((current) => current.filter((u) => u.key !== item.key)), 4000);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        patch(item.key, {
          state: 'duplicate',
          message: `A file called ${item.file.name} is already here.`,
        });
      } else {
        const rejected = err instanceof ApiError ? (err.body?.rejected as { message: string }[] | undefined) : undefined;
        patch(item.key, { state: 'failed', message: rejected?.[0]?.message ?? (err as Error).message });
      }
    }
    await reloadDocuments();
  }

  function add(files: File[], replaces?: DocumentRecord) {
    if (files.length === 0) return;
    setError(null);
    const items: UploadItem[] = files.map((file) => {
      const problem = uploadProblem(file.name, file.size);
      return {
        key: nextKey.current++,
        file,
        replaces,
        state: problem ? 'failed' : 'waiting',
        progress: 0,
        message: problem ?? undefined,
      };
    });
    setUploads((current) => [...current, ...items]);
    // A bad file is shown with its reason; the good ones still go up.
    queue.current.push(...items.filter((item) => item.state === 'waiting'));
    if (inputRef.current) inputRef.current.value = '';
    void drain();
  }

  function onDuplicate(item: UploadItem, choice: 'replace' | 'keep' | 'skip') {
    if (choice === 'skip') {
      setUploads((current) => current.filter((u) => u.key !== item.key));
      return;
    }
    void send(item, choice);
  }

  function replaceWith(file: File | undefined) {
    const old = replacing.current;
    replacing.current = null;
    if (replaceRef.current) replaceRef.current.value = '';
    if (file && old) add([file], old);
  }

  function onDrop(event: DragEvent) {
    event.preventDefault();
    setDragging(false);
    if (canEdit) add([...event.dataTransfer.files]);
  }

  /** Hides the row at once and removes the file after 8 seconds, unless Undo is pressed. */
  async function remove(doc: DocumentRecord, stopReading: boolean) {
    const ok = await confirm({
      title: stopReading ? `Stop reading ${doc.filename}?` : `Remove ${doc.filename}?`,
      body: stopReading
        ? 'The file is removed and the bot never uses it.'
        : 'The bot stops using it straight away. You can undo this for a few seconds.',
      confirmLabel: stopReading ? 'Stop and remove' : 'Remove',
      danger: true,
    });
    if (!ok) return;
    setError(null);
    setHidden((current) => new Set(current).add(doc.id));
    const unhide = () =>
      setHidden((current) => {
        const next = new Set(current);
        next.delete(doc.id);
        return next;
      });
    toast({
      message: `Removed ${doc.filename}.`,
      actionLabel: 'Undo',
      onAction: unhide,
      onExpire: () => {
        deleteDocument(doc.id)
          .then(() => reloadDocuments())
          .catch((err: Error) => setError(`${doc.filename} was not removed. ${err.message}`))
          .finally(unhide);
      },
    });
  }

  async function reindex(doc: DocumentRecord) {
    setError(null);
    try {
      await reindexDocument(doc.id);
      setReindexing((current) => new Set(current).add(doc.id));
      toast({ message: `Reading ${doc.filename} again. It will be Ready in a moment.`, duration: 4000 });
      await reloadDocuments();
    } catch (err) {
      setError(`${doc.filename} could not be read again. ${(err as Error).message}`);
    }
  }

  const shown = documents.filter((doc) => !hidden.has(doc.id));

  return (
    <>
      <h1>Documents</h1>
      <p className="lede">
        The bot answers only from files marked Ready.
        {!canEdit && ' You can look at the files; an owner or editor can add or remove them.'}
      </p>

      {error && (
        <p className="notice error" role="alert">
          {error}
        </p>
      )}

      <div className="columns">
        <div>
          {canEdit && (
            <div
              className="dropzone"
              data-active={dragging}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
            >
              <div>
                <p>Drop files here, or choose files</p>
                <small>PDF, Word, text or Markdown, up to 10 MB each. Scanned PDFs need text you can select.</small>
              </div>
              <input
                ref={inputRef}
                type="file"
                multiple
                accept={ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => add([...(event.target.files ?? [])])}
              />
              <input
                ref={replaceRef}
                type="file"
                accept={ACCEPT}
                className="sr-only"
                tabIndex={-1}
                aria-hidden="true"
                onChange={(event) => replaceWith(event.target.files?.[0])}
              />
              <button className="button" type="button" onClick={() => inputRef.current?.click()}>
                Choose files
              </button>
            </div>
          )}

          {uploads.length > 0 && (
            <ul className="upload-list" aria-label="Files being added" aria-live="polite">
              {uploads.map((item) => (
                <li key={item.key} className="upload-item" data-state={item.state}>
                  <div className="upload-line">
                    <span className="upload-name">{item.file.name}</span>
                    <span className="upload-state">
                      {item.state === 'waiting' && 'Waiting'}
                      {item.state === 'uploading' && `${Math.round(item.progress * 100)}%`}
                      {item.state === 'done' && 'Added'}
                      {item.state === 'failed' && 'Not added'}
                      {item.state === 'duplicate' && 'Already here'}
                    </span>
                  </div>
                  {(item.state === 'uploading' || item.state === 'waiting') && (
                    <progress className="upload-bar" max={1} value={item.progress} aria-label={`Uploading ${item.file.name}`} />
                  )}
                  {item.message && <p className="upload-message">{item.message}</p>}
                  {item.state === 'duplicate' && (
                    <div className="upload-actions">
                      <button type="button" className="button small" onClick={() => onDuplicate(item, 'replace')}>
                        Replace it
                      </button>
                      <button type="button" className="button quiet small" onClick={() => onDuplicate(item, 'keep')}>
                        Keep both
                      </button>
                      <button type="button" className="link-button" onClick={() => onDuplicate(item, 'skip')}>
                        Skip
                      </button>
                    </div>
                  )}
                  {item.state === 'failed' && (
                    <div className="upload-actions">
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => setUploads((current) => current.filter((u) => u.key !== item.key))}
                      >
                        Dismiss
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}

          {!loaded ? (
            <div className="panel">
              <Loader label="Loading documents" />
            </div>
          ) : loadError ? (
            <ErrorState message={loadError} onRetry={() => void reloadDocuments()} />
          ) : (
            <table className="doc-table">
              <thead>
                <tr>
                  <th scope="col">File</th>
                  <th scope="col" className="numeric hide-small">
                    Pages
                  </th>
                  <th scope="col" className="numeric hide-small">
                    Passages
                  </th>
                  <th scope="col">Status</th>
                  <th scope="col" className="hide-small">
                    Updated
                  </th>
                  {canEdit && (
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {shown.length === 0 && (
                  <tr>
                    <td colSpan={canEdit ? 6 : 5} className="table-empty">
                      <strong>No documents yet.</strong> Add your help articles, policies or manuals, and the bot can
                      start answering from them.
                    </td>
                  </tr>
                )}
                {shown.map((doc) => {
                  const busy = doc.status === 'queued' || doc.status === 'processing';
                  const again = reindexing.has(doc.id) && busy;
                  return (
                    <tr key={doc.id} id={`doc-${doc.id}`} data-highlight={doc.id === highlight}>
                      <td className="doc-name">
                        {doc.status === 'ready' ? (
                          <Link href={`/documents/${doc.id}`} title="See the passages the bot reads">
                            {doc.filename}
                          </Link>
                        ) : (
                          doc.filename
                        )}
                        <span className="doc-kind">
                          {fileKind(doc.filename, doc.mimeType)}, {formatSize(doc.sizeBytes)}
                        </span>
                      </td>
                      <td className="numeric hide-small" data-label="Pages">
                        {doc.pageCount || '—'}
                      </td>
                      <td className="numeric hide-small" data-label="Passages">
                        {doc.status === 'ready' ? doc.chunkCount : '—'}
                      </td>
                      <td className="doc-status">
                        <span className={`status ${doc.status}`}>{again ? 'Reading again' : STATUS_LABEL[doc.status]}</span>
                        {doc.status === 'processing' && <span className="progress" aria-hidden="true" />}
                        {doc.error && <span className="doc-error">{doc.error}</span>}
                      </td>
                      <td className="hide-small doc-updated" data-label="Updated">
                        <time dateTime={doc.updatedAt ?? doc.createdAt}>{formatWhen(doc.updatedAt ?? doc.createdAt)}</time>
                      </td>
                      {canEdit && (
                        <td className="doc-actions">
                          {busy && !again && (
                            <button
                              type="button"
                              className="link-button"
                              aria-label={`Cancel ${doc.filename}`}
                              onClick={() => void remove(doc, true)}
                            >
                              Cancel
                            </button>
                          )}
                          {doc.status === 'failed' && (
                            <button
                              type="button"
                              className="link-button"
                              aria-label={`Replace ${doc.filename}`}
                              onClick={() => {
                                replacing.current = doc;
                                replaceRef.current?.click();
                              }}
                            >
                              Replace
                            </button>
                          )}
                          {doc.status === 'ready' && (
                            <button
                              type="button"
                              className="link-button"
                              aria-label={`Re-index ${doc.filename}`}
                              title="Read the file again, for example after changing how passages are split"
                              onClick={() => void reindex(doc)}
                            >
                              Re-index
                            </button>
                          )}
                          {!busy && (
                            <button
                              type="button"
                              className="link-button danger"
                              aria-label={`Remove ${doc.filename}`}
                              onClick={() => void remove(doc, false)}
                            >
                              Remove
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        <aside className="panel side">
          <h2>Questions the bot couldn&apos;t answer this week</h2>
          <p>Add a document that covers these, and the bot can answer them next time.</p>
          {!loaded ? null : unanswered.length === 0 ? (
            <p className="side-empty">None this week. Every question found a passage.</p>
          ) : (
            <ul>
              {unanswered.map((item) => (
                <li key={item.question}>
                  {item.question}
                  <span className="asked">{askedLine(item.count, item.lastAskedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </aside>
      </div>
    </>
  );
}
