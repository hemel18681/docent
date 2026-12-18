'use client';

import { documentsSummary, initial } from '@/lib/format';
import { useConsole } from './console-context';

/**
 * The side bar's card: which bot this console runs and how its documents stand.
 * It reads the console's shared copies, so an upload, a removal or a rename shows here at once.
 */
export function BotCard() {
  const { bot, documents, documentsLoaded } = useConsole();
  if (!bot) return <div className="bot-card" aria-hidden="true" />;
  return (
    <div className="bot-card">
      <span className="avatar" style={{ background: bot.accentColor }} aria-hidden="true">
        {initial(bot.name)}
      </span>
      <span>
        <span className="bot-card-label">Bot</span>
        <span className="bot-card-name">{bot.name}</span>
        {documentsLoaded && (
          <span className="bot-card-meta">{documentsSummary(documents.map((d) => d.status))}</span>
        )}
      </span>
    </div>
  );
}
