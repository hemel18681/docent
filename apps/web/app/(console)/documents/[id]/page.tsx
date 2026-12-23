'use client';

import Link from 'next/link';
import { useParams, useSearchParams } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import { SourceQuote } from '@/components/answer';
import { Loader } from '@/components/loader';
import { ErrorState } from '@/components/states';
import { ApiError, DocumentRecord, getPassages, Passage } from '@/lib/api';
import { fileKind, formatSize, plural, whenPhrase } from '@/lib/format';

export default function DocumentViewerPage() {
  return (
    <Suspense fallback={<Loader label="Loading the document" />}>
      <DocumentViewer />
    </Suspense>
  );
}

/**
 * Every passage the bot reads from one file, in order. "Open in Documents" from a
 * citation lands here with that passage marked, so the person sees it in context.
 */
function DocumentViewer() {
  const { id } = useParams<{ id: string }>();
  const passageId = useSearchParams().get('passage');
  const [data, setData] = useState<{ document: DocumentRecord; passages: Passage[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState(false);

  async function load() {
    setError(null);
    try {
      setData(await getPassages(id));
    } catch (err) {
      if (err instanceof ApiError && (err.status === 404 || err.status === 400)) setMissing(true);
      else setError((err as Error).message);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  // The layout's title says "Documents"; name the file once it is known.
  useEffect(() => {
    if (data) document.title = `${data.document.filename} | Docent`;
  }, [data]);

  useEffect(() => {
    if (data && passageId) document.getElementById(`passage-${passageId}`)?.scrollIntoView({ block: 'center' });
  }, [data, passageId]);

  if (missing) {
    return (
      <>
        <p className="back-link">
          <Link href="/documents">Back to Documents</Link>
        </p>
        <h1>This document is gone</h1>
        <p className="lede">It was removed or replaced, so the bot no longer reads it.</p>
      </>
    );
  }
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!data) return <Loader label="Loading the document" />;

  const { document: doc, passages } = data;
  return (
    <>
      <p className="back-link">
        <Link href="/documents">Back to Documents</Link>
      </p>
      <h1 className="doc-title">{doc.filename}</h1>
      <p className="lede">
        {fileKind(doc.filename, doc.mimeType)}, {formatSize(doc.sizeBytes)}
        {doc.pageCount ? `, ${plural(doc.pageCount, 'page')}` : ''}. Split into {plural(passages.length, 'passage')}{' '}
        that the bot searches. Last read <time dateTime={doc.updatedAt}>{whenPhrase(doc.updatedAt)}</time>.
      </p>
      {doc.status !== 'ready' && (
        <p className="notice" role="status">
          This file is not Ready yet, so the bot does not use it.
        </p>
      )}
      <ol className="passage-list">
        {passages.map((passage) => {
          const opened = passage.id === passageId;
          return (
            <li key={passage.id} id={`passage-${passage.id}`} className="panel passage" data-highlight={opened}>
              <p className="passage-where">
                Passage {passage.ordinal + 1}, page {passage.page}
                {opened && <span className="pill">Used in the answer</span>}
              </p>
              <SourceQuote source={{ n: 0, text: passage.text }} answer="" cited={false} />
            </li>
          );
        })}
      </ol>
    </>
  );
}
