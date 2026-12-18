'use client';

import Link from 'next/link';
import { FormEvent, ReactNode, useCallback, useEffect, useState } from 'react';
import { useConsole } from '@/components/console-context';
import { Loader } from '@/components/loader';
import { ErrorState } from '@/components/states';
import { ApiError, BotSettings, BotTone, getSettings, NotFoundStyle, saveSettings } from '@/lib/api';
import { initial } from '@/lib/format';
import { embedCode } from '@/lib/widget';

const SWATCHES = [
  { name: 'Teal', hex: '#1d6b62' },
  { name: 'Ink blue', hex: '#24427a' },
  { name: 'Plum', hex: '#6b2f5c' },
  { name: 'Rust', hex: '#a4461c' },
];

const TONES: { value: BotTone; label: string }[] = [
  { value: 'friendly', label: 'Friendly and short' },
  { value: 'formal', label: 'Formal' },
  { value: 'detailed', label: 'Detailed' },
];

const NOT_FOUND: { value: NotFoundStyle; label: string }[] = [
  { value: 'say-so-with-email', label: 'Say so and share the support email' },
  { value: 'say-so', label: 'Say so only' },
];

const QUESTION_SLOTS = 3;

/** The form keeps three question boxes and the websites as text, one per line. */
interface Draft extends Omit<BotSettings, 'suggestedQuestions' | 'allowedDomains'> {
  suggestedQuestions: string[];
  allowedDomains: string;
}

const toDraft = (s: BotSettings): Draft => ({
  ...s,
  suggestedQuestions: Array.from({ length: QUESTION_SLOTS }, (_, i) => s.suggestedQuestions[i] ?? ''),
  allowedDomains: s.allowedDomains.join('\n'),
});

const lines = (text: string) =>
  text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

const fromDraft = (d: Draft): BotSettings => ({
  ...d,
  suggestedQuestions: d.suggestedQuestions.map((q) => q.trim()).filter(Boolean),
  allowedDomains: lines(d.allowedDomains),
});

/** The server numbers questions after empty boxes are dropped; this maps its keys back to the boxes. */
function fieldErrors(fields: Record<string, string>, draft: Draft): Record<string, string> {
  const filled = draft.suggestedQuestions.map((q, i) => (q.trim() ? i : -1)).filter((i) => i >= 0);
  const result: Record<string, string> = {};
  for (const [key, message] of Object.entries(fields)) {
    const match = key.match(/^suggestedQuestions\.(\d+)$/);
    result[match ? `suggestedQuestions.${filled[Number(match[1])] ?? 0}` : key] = message;
  }
  return result;
}

const LABELS: Record<string, string> = {
  name: 'Bot name',
  accentColor: 'Accent colour',
  welcomeMessage: 'Welcome message',
  suggestedQuestions: 'Suggested questions',
  tone: 'Tone',
  notFound: 'When nothing is found',
  supportEmail: 'Support email',
  extraInstruction: 'Extra instruction',
  allowedDomains: 'Websites allowed to show the widget',
};

function FieldError({ id, message }: { id: string; message?: string }) {
  if (!message) return null;
  return (
    <p className="field-error" id={id}>
      {message}
    </p>
  );
}

export default function SettingsPage() {
  const { canEdit, reloadBot, setLeaveWarning, confirm } = useConsole();
  const [saved, setSaved] = useState<Draft | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState('');
  // On phones the form and the preview are two tabs, so Save never sits far below the field you changed.
  const [tab, setTab] = useState<'form' | 'preview'>('form');

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const settings = toDraft(await getSettings());
      setSaved(settings);
      setDraft(settings);
    } catch (error) {
      if (!(error instanceof ApiError && error.status === 401)) setLoadError((error as Error).message);
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    void load();
  }, [load]);

  const changed = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);

  // Ask before leaving with unsaved changes: the menu asks in the page, closing the tab asks in the browser.
  useEffect(() => {
    setLeaveWarning(changed ? 'Your changes to Branding and embed are not saved yet.' : null);
    if (!changed) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [changed, setLeaveWarning]);

  useEffect(() => () => setLeaveWarning(null), [setLeaveWarning]);

  if (loadError) return <ErrorState message={loadError} onRetry={() => void load()} />;
  if (!draft || !saved) return <Loader label="Loading settings" />;

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((current) => (current ? { ...current, [key]: value } : current));
    setNotice('');
    // Typing in a field clears its own error; the others stay until the next save.
    setErrors((current) => {
      if (!Object.keys(current).some((k) => k === key || k.startsWith(`${String(key)}.`))) return current;
      const next = { ...current };
      for (const k of Object.keys(next)) if (k === key || k.startsWith(`${String(key)}.`)) delete next[k];
      return next;
    });
  };

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!draft) return;
    setSaving(true);
    setErrors({});
    setSaveError(null);
    try {
      const result = toDraft(await saveSettings(fromDraft(draft)));
      setSaved(result);
      setDraft(result);
      setNotice('Changes saved. The widget uses them from the next visit.');
      void reloadBot();
    } catch (error) {
      const fields = error instanceof ApiError ? error.fields : {};
      if (Object.keys(fields).length) {
        const mapped = fieldErrors(fields, draft);
        setErrors(mapped);
        setTab('form');
        const first = Object.keys(mapped)[0];
        requestAnimationFrame(() => document.getElementById(fieldId(first))?.focus());
      } else {
        setSaveError((error as Error).message);
      }
    } finally {
      setSaving(false);
    }
  }

  async function discard() {
    const ok = await confirm({
      title: 'Throw away your changes?',
      body: 'The settings go back to how they were last saved.',
      confirmLabel: 'Throw away',
      danger: true,
    });
    if (ok && saved) {
      setDraft(saved);
      setErrors({});
    }
  }

  const code = embedCode(origin || 'https://your-docent-site');
  const preview = fromDraft(draft);
  const customColor = !SWATCHES.some((s) => s.hex === draft.accentColor);
  const errorCount = Object.keys(errors).length;
  const describe = (key: string, help?: string) => [errors[key] ? `${key}-error` : '', help ?? ''].filter(Boolean).join(' ') || undefined;
  const field = (key: string, children: ReactNode, className = 'field') => (
    <div className={className} data-invalid={Boolean(errors[key])}>
      {children}
      <FieldError id={`${key}-error`} message={errors[key]} />
    </div>
  );

  return (
    <form onSubmit={onSubmit} noValidate className="settings-form">
      <h1>Branding and embed</h1>
      <p className="lede">How the bot looks and talks on your website, and the code that puts it there.</p>

      {!canEdit && (
        <p className="notice" role="status">
          You can look at these settings. An owner or editor can change them.
        </p>
      )}
      {notice && (
        <p className="notice success" role="status">
          {notice}
        </p>
      )}
      {errorCount > 0 && (
        <div className="notice error" role="alert">
          <strong>{errorCount === 1 ? 'One field needs a change before saving:' : `${errorCount} fields need a change before saving:`}</strong>
          <ul>
            {Object.keys(errors).map((key) => (
              <li key={key}>
                <a
                  href={`#${fieldId(key)}`}
                  onClick={(event) => {
                    event.preventDefault();
                    document.getElementById(fieldId(key))?.focus();
                  }}
                >
                  {LABELS[key.split('.')[0]] ?? key}
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
      {saveError && (
        <p className="notice error" role="alert">
          The changes were not saved. {saveError}
        </p>
      )}

      <div className="tabs narrow-only" role="tablist" aria-label="Branding and embed">
        <button type="button" role="tab" aria-selected={tab === 'form'} onClick={() => setTab('form')}>
          Settings
        </button>
        <button type="button" role="tab" aria-selected={tab === 'preview'} onClick={() => setTab('preview')}>
          Preview and code
        </button>
      </div>

      <div className="settings-layout" data-tab={tab}>
        <fieldset className="panel form-panel" disabled={!canEdit}>
          {field(
            'name',
            <>
              <label htmlFor="name">Bot name</label>
              <input
                id="name"
                value={draft.name}
                maxLength={60}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={describe('name')}
                onChange={(e) => set('name', e.target.value)}
              />
            </>,
          )}

          <fieldset className="field" data-invalid={Boolean(errors.accentColor)}>
            <legend>Accent colour</legend>
            <div className="swatches">
              {SWATCHES.map((swatch) => (
                <label key={swatch.hex} className="swatch" title={swatch.name}>
                  <input
                    type="radio"
                    name="accent"
                    value={swatch.hex}
                    className="sr-only"
                    checked={draft.accentColor === swatch.hex}
                    onChange={() => set('accentColor', swatch.hex)}
                  />
                  <span style={{ background: swatch.hex }} aria-hidden="true" />
                  <span className="sr-only">{swatch.name}</span>
                </label>
              ))}
              <label className="swatch custom" data-checked={customColor}>
                <input
                  id="accentColor"
                  type="color"
                  value={draft.accentColor}
                  onChange={(e) => set('accentColor', e.target.value.toLowerCase())}
                />
                <span className="swatch-label">
                  Custom
                  <span className="sr-only">colour</span>
                  {customColor && <span className="swatch-hex"> {draft.accentColor}</span>}
                </span>
              </label>
            </div>
            <FieldError id="accentColor-error" message={errors.accentColor} />
          </fieldset>

          {field(
            'welcomeMessage',
            <>
              <label htmlFor="welcomeMessage">Welcome message</label>
              <textarea
                id="welcomeMessage"
                rows={2}
                maxLength={300}
                value={draft.welcomeMessage}
                aria-invalid={Boolean(errors.welcomeMessage)}
                aria-describedby={describe('welcomeMessage')}
                onChange={(e) => set('welcomeMessage', e.target.value)}
              />
            </>,
          )}

          <fieldset className="field" data-invalid={Boolean(errors.suggestedQuestions)}>
            <legend>Suggested questions</legend>
            <small id="suggested-help">Visitors can tap these before they type. Leave a box empty to show fewer.</small>
            {draft.suggestedQuestions.map((question, index) => {
              const key = `suggestedQuestions.${index}`;
              return (
                <div key={index} className="question-slot" data-invalid={Boolean(errors[key])}>
                  <label htmlFor={fieldId(key)} className="sr-only">
                    Suggested question {index + 1}
                  </label>
                  <input
                    id={fieldId(key)}
                    value={question}
                    maxLength={120}
                    placeholder={['Do you ship abroad?', 'How do returns work?', 'Is there a warranty?'][index]}
                    aria-invalid={Boolean(errors[key])}
                    aria-describedby={describe(key, 'suggested-help')}
                    onChange={(e) => {
                      const next = [...draft.suggestedQuestions];
                      next[index] = e.target.value;
                      set('suggestedQuestions', next);
                    }}
                  />
                  <FieldError id={`${key}-error`} message={errors[key]} />
                </div>
              );
            })}
            <FieldError id="suggestedQuestions-error" message={errors.suggestedQuestions} />
          </fieldset>

          <fieldset className="field">
            <legend>Tone</legend>
            <div className="segmented">
              {TONES.map((tone) => (
                <label key={tone.value}>
                  <input
                    type="radio"
                    name="tone"
                    value={tone.value}
                    checked={draft.tone === tone.value}
                    onChange={() => set('tone', tone.value)}
                  />
                  <span>{tone.label}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="field">
            <legend>When nothing is found</legend>
            {NOT_FOUND.map((option) => (
              <label key={option.value} className="radio-row">
                <input
                  type="radio"
                  name="notFound"
                  value={option.value}
                  checked={draft.notFound === option.value}
                  onChange={() => set('notFound', option.value)}
                />
                {option.label}
              </label>
            ))}
            {draft.notFound === 'say-so-with-email' &&
              field(
                'supportEmail',
                <>
                  <label htmlFor="supportEmail">Support email</label>
                  <input
                    id="supportEmail"
                    type="email"
                    autoComplete="off"
                    placeholder="help@yourshop.com"
                    value={draft.supportEmail}
                    aria-invalid={Boolean(errors.supportEmail)}
                    aria-describedby={describe('supportEmail')}
                    onChange={(e) => set('supportEmail', e.target.value)}
                  />
                </>,
                'field nested',
              )}
          </fieldset>

          {field(
            'extraInstruction',
            <>
              <label htmlFor="extraInstruction">Extra instruction for the bot</label>
              <textarea
                id="extraInstruction"
                rows={2}
                maxLength={500}
                value={draft.extraInstruction}
                aria-invalid={Boolean(errors.extraInstruction)}
                aria-describedby={describe('extraInstruction', 'extra-help')}
                onChange={(e) => set('extraInstruction', e.target.value)}
              />
              <small id="extra-help">The bot still answers only from your documents.</small>
            </>,
          )}

          {field(
            'allowedDomains',
            <>
              <label htmlFor="allowedDomains">Websites allowed to show the widget</label>
              <textarea
                id="allowedDomains"
                rows={3}
                placeholder="northwind.example"
                value={draft.allowedDomains}
                aria-invalid={Boolean(errors.allowedDomains)}
                aria-describedby={describe('allowedDomains', 'domains-help')}
                onChange={(e) => set('allowedDomains', e.target.value)}
              />
              <small id="domains-help">One per line, like shop.example. Add each subdomain you use, such as www.</small>
            </>,
          )}
        </fieldset>

        <div className="settings-side">
          <section className="panel preview" aria-label="Preview">
            <h2>Preview</h2>
            <div className="mini-widget" style={{ ['--accent' as string]: preview.accentColor }}>
              <div className="mini-head">
                <span className="avatar">{initial(preview.name || 'D')}</span>
                <strong>{preview.name || 'Your bot'}</strong>
              </div>
              <p className="mini-bubble">{preview.welcomeMessage || 'Hi, ask me anything.'}</p>
              <div className="mini-chips">
                {preview.suggestedQuestions.slice(0, 3).map((q) => (
                  <span key={q} className="chip">
                    {q}
                  </span>
                ))}
              </div>
              <div className="mini-input">Ask a question</div>
            </div>
          </section>

          <section className="panel embed" aria-label="Add to a website">
            <h2>Add to a website</h2>
            <pre>
              <code>{code}</code>
            </pre>
            <div className="embed-actions">
              <button
                type="button"
                className="button quiet"
                onClick={() =>
                  void navigator.clipboard?.writeText(code).then(
                    () => {
                      setCopied(true);
                      setTimeout(() => setCopied(false), 2000);
                    },
                    () => setCopied(false),
                  )
                }
              >
                {copied ? 'Copied' : 'Copy code'}
              </button>
              <Link className="button quiet" href="/sample" target="_blank">
                See it on a sample page
              </Link>
            </div>
            <p className="source-hint">
              Paste it before the closing body tag. It only works on the websites in &ldquo;Websites allowed to show the
              widget&rdquo;.
            </p>
          </section>
        </div>
      </div>

      {canEdit && (
        <div className="save-bar" data-changed={changed}>
          <span className="save-bar-text" role="status">
            {changed ? 'You have unsaved changes.' : 'All changes saved.'}
          </span>
          {changed && (
            <button type="button" className="button quiet" disabled={saving} onClick={() => void discard()}>
              Discard
            </button>
          )}
          <button className="button" type="submit" disabled={saving || !changed}>
            {saving ? 'Saving…' : 'Save changes'}
          </button>
        </div>
      )}
    </form>
  );
}

/** The id of the input for an error key, so the error list can move focus there. */
function fieldId(key: string): string {
  return key.replace('.', '-');
}
