import { Fragment, ReactNode } from 'react';
import type { SourceRef } from '@/lib/api';
import { parseBlocks, parseInline } from '@/lib/markdown';
import { citingSentence, passageView, Unit } from '@/lib/passage';
import { splitCitations } from '@/lib/sse';
import type { Turn } from '@/lib/use-chat';

/** Bold and code inside a line, with [n] citations turned into buttons when onCite is given. */
function InlineText({
  text,
  selected,
  onCite,
}: {
  text: string;
  selected?: number;
  onCite?: (n: number) => void;
}) {
  return (
    <>
      {splitCitations(text).map((part, index) => {
        if (part.kind === 'cite') {
          return onCite ? (
            <button
              key={index}
              type="button"
              className="cite"
              aria-label={`Show source ${part.n}`}
              aria-pressed={selected === part.n}
              onClick={() => onCite(part.n)}
            >
              {part.n}
            </button>
          ) : (
            <span key={index} className="cite static">
              {part.n}
            </span>
          );
        }
        return (
          <Fragment key={index}>
            {parseInline(part.value).map((piece, i) =>
              piece.kind === 'strong' ? (
                <strong key={i}>{piece.value}</strong>
              ) : piece.kind === 'code' ? (
                <code key={i}>{piece.value}</code>
              ) : (
                <Fragment key={i}>{piece.value}</Fragment>
              ),
            )}
          </Fragment>
        );
      })}
    </>
  );
}

/**
 * An answer as readable text: paragraphs, lists and bold from a real model's Markdown,
 * with each [n] citation a button that opens the passage. No # or ** ever shows.
 */
export function MarkdownAnswer({
  text,
  selected,
  onCite,
  className,
}: {
  text: string;
  selected?: number;
  onCite?: (n: number) => void;
  className?: string;
}) {
  const blocks = parseBlocks(text);
  const inline = (value: string) => <InlineText text={value} selected={selected} onCite={onCite} />;
  return (
    <div className={className ? `answer-text ${className}` : 'answer-text'}>
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return (
              <p key={index} className="answer-heading">
                {inline(block.text)}
              </p>
            );
          case 'paragraph':
            return <p key={index}>{inline(block.text)}</p>;
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List key={index}>
                {block.items.map((item, i) => (
                  <li key={i}>{inline(item)}</li>
                ))}
              </List>
            );
          }
          case 'table':
            return (
              <div key={index} className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {block.header.map((cell, i) => (
                        <th key={i} scope="col">
                          {inline(cell)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((cell, i) => (
                          <td key={i}>{inline(cell)}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}

/** A streaming or finished answer in the chat test and the widget. */
export function AnswerText({
  turn,
  selected,
  onCite,
}: {
  turn: Turn;
  selected?: number;
  onCite: (n: number) => void;
}) {
  if (turn.error) return <span className="notice error">{turn.error}</span>;
  if (turn.searching) {
    return (
      <span className="searching" role="status">
        Searching your documents…
      </span>
    );
  }
  return <MarkdownAnswer text={turn.text} selected={selected} onCite={onCite} className={turn.pending ? 'typing' : undefined} />;
}

function UnitText({ unit }: { unit: Unit }): ReactNode {
  return unit.marked ? <mark>{unit.text}</mark> : unit.text;
}

/**
 * The passage laid out as in its document, with the sentence, list item or table row the
 * answer used marked in yellow. A passage the answer didn't cite gets no mark.
 */
export function SourceQuote({
  source,
  answer,
  cited = true,
}: {
  source: Pick<SourceRef, 'n' | 'text'>;
  answer: string;
  cited?: boolean;
}) {
  const blocks = passageView(source.text, cited ? citingSentence(answer, source.n) : null);
  return (
    <div className="source-text">
      {blocks.map((block, index) => {
        switch (block.kind) {
          case 'heading':
            return (
              <p key={index} className="source-heading">
                <UnitText unit={block.unit} />
              </p>
            );
          case 'paragraph':
            return (
              <p key={index}>
                {block.units.map((unit, i) => (
                  <Fragment key={i}>
                    {i > 0 && ' '}
                    <UnitText unit={unit} />
                  </Fragment>
                ))}
              </p>
            );
          case 'list': {
            const List = block.ordered ? 'ol' : 'ul';
            return (
              <List key={index}>
                {block.items.map((unit, i) => (
                  <li key={i}>
                    <UnitText unit={unit} />
                  </li>
                ))}
              </List>
            );
          }
          case 'table':
            return (
              <div key={index} className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {block.header.map((cell, i) => (
                        <th key={i} scope="col">
                          {cell}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, r) => (
                      <tr key={r} className={row.marked ? 'marked' : undefined}>
                        {row.cells.map((cell, i) => (
                          <td key={i}>{row.marked ? <mark>{cell}</mark> : cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
        }
      })}
    </div>
  );
}
