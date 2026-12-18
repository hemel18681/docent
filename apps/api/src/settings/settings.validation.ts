import { BotSettings, BotTone, NotFoundStyle } from '../store/types';

export const TONES: readonly BotTone[] = ['friendly', 'formal', 'detailed'];
export const NOT_FOUND_STYLES: readonly NotFoundStyle[] = ['say-so', 'say-so-with-email'];

export const LIMITS = {
  name: 60,
  welcomeMessage: 300,
  suggestedQuestions: 3,
  suggestedQuestion: 120,
  extraInstruction: 500,
  allowedDomains: 20,
} as const;

/**
 * Every problem in plain words, keyed by the form field it belongs to, so the
 * Branding page can show each message under its own field.
 */
export class SettingsValidationError extends Error {
  constructor(readonly fields: Record<string, string>) {
    super(Object.values(fields).join(' '));
  }

  get problems(): string[] {
    return Object.values(this.fields);
  }
}

const COLOR = /^#[0-9a-f]{6}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Turns what a person types ("https://www.Shop.com/help", "shop.com:443") into a
 * plain host name ("www.shop.com"), or null when it is not a website.
 */
export function normalizeDomain(input: string): string | null {
  let value = input.trim().toLowerCase();
  if (!value) return null;
  value = value.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  value = value.split(/[/?#]/)[0];
  value = value.replace(/:\d+$/, '').replace(/\.$/, '');
  if (value === 'localhost') return value;
  return HOST.test(value) ? value : null;
}

type Problems = Record<string, string>;

function text(value: unknown, field: string, label: string, max: number, problems: Problems): string {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') {
    problems[field] ??= `${label} must be text.`;
    return '';
  }
  const trimmed = value.trim();
  if (trimmed.length > max) problems[field] ??= `Keep ${label.toLowerCase()} to ${max} characters or fewer.`;
  return trimmed;
}

/** Checks a settings body by hand, so the starter needs no validation library. */
export function parseSettings(body: unknown): BotSettings {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const problems: Problems = {};

  const name = text(input.name, 'name', 'The name', LIMITS.name, problems);
  if (!name) problems.name ??= 'Give the bot a name. Visitors see it at the top of the chat.';

  const accentColor = typeof input.accentColor === 'string' ? input.accentColor.trim().toLowerCase() : '';
  if (!COLOR.test(accentColor)) problems.accentColor = 'Pick a colour, or type one like #1d6b62.';

  const welcomeMessage = text(input.welcomeMessage, 'welcomeMessage', 'The welcome message', LIMITS.welcomeMessage, problems);

  let suggestedQuestions: string[] = [];
  if (input.suggestedQuestions !== undefined) {
    if (!Array.isArray(input.suggestedQuestions)) {
      problems.suggestedQuestions = 'Suggested questions must be a list.';
    } else {
      suggestedQuestions = input.suggestedQuestions
        .map((q, i) => text(q, `suggestedQuestions.${i}`, 'Each question', LIMITS.suggestedQuestion, problems))
        .filter(Boolean);
      if (suggestedQuestions.length > LIMITS.suggestedQuestions) {
        problems.suggestedQuestions = `Use up to ${LIMITS.suggestedQuestions} suggested questions.`;
      }
    }
  }

  const tone = input.tone as BotTone;
  if (!TONES.includes(tone)) problems.tone = 'Choose how the bot should sound.';

  const notFound = input.notFound as NotFoundStyle;
  if (!NOT_FOUND_STYLES.includes(notFound)) problems.notFound = 'Choose what the bot says when it finds nothing.';

  const supportEmail = text(input.supportEmail, 'supportEmail', 'The support email', 254, problems);
  if (supportEmail && !EMAIL.test(supportEmail)) {
    problems.supportEmail ??= 'Enter an email address, like help@yourshop.com.';
  }
  if (notFound === 'say-so-with-email' && !supportEmail) {
    problems.supportEmail ??= 'Add a support email, or choose "Say so only".';
  }

  const extraInstruction = text(
    input.extraInstruction,
    'extraInstruction',
    'The extra instruction',
    LIMITS.extraInstruction,
    problems,
  );

  const allowedDomains: string[] = [];
  if (input.allowedDomains !== undefined) {
    if (!Array.isArray(input.allowedDomains)) {
      problems.allowedDomains = 'Websites must be a list.';
    } else {
      const bad: string[] = [];
      for (const raw of input.allowedDomains) {
        if (typeof raw !== 'string' || !raw.trim()) continue;
        const host = normalizeDomain(raw);
        if (!host) bad.push(`"${raw.trim().slice(0, 80)}"`);
        else if (!allowedDomains.includes(host)) allowedDomains.push(host);
      }
      if (bad.length) {
        problems.allowedDomains = `${bad.join(', ')} ${bad.length === 1 ? 'is not a website address' : 'are not website addresses'}. Use a name like shop.example, one per line.`;
      } else if (allowedDomains.length > LIMITS.allowedDomains) {
        problems.allowedDomains = `Use up to ${LIMITS.allowedDomains} websites.`;
      }
    }
  }

  if (Object.keys(problems).length) throw new SettingsValidationError(problems);
  return {
    name,
    accentColor,
    welcomeMessage,
    suggestedQuestions,
    tone,
    notFound,
    supportEmail,
    extraInstruction,
    allowedDomains,
  };
}
