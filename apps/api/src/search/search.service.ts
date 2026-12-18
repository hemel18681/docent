import { Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { EMBEDDING_MODEL, EmbeddingModel } from '../ai/types';
import { STORE, Store } from '../store/types';
import { FusedHit, reciprocalRankFusion } from './rrf';

/**
 * Hybrid search: meaning (vectors) and exact words (full-text) run side by side,
 * then reciprocal rank fusion merges them. Keyword search catches product codes,
 * names and numbers that small embedding models often miss.
 */
@Injectable()
export class SearchService {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    @Inject(EMBEDDING_MODEL) private readonly embeddings: EmbeddingModel,
  ) {}

  async search(botId: string, query: string, limit = this.config.retrieval.topK): Promise<FusedHit[]> {
    const { candidates, minVectorScore } = this.config.retrieval;
    const [embedding] = await this.embeddings.embed([query]);
    const [vectorHits, keywordHits] = await Promise.all([
      this.store.vectorSearch(botId, embedding, candidates),
      this.store.keywordSearch(botId, query, candidates),
    ]);
    // Weak vector matches are dropped, so a question about something not in the
    // documents gets "not found" instead of the nearest unrelated passage.
    const relevantVector = vectorHits.filter((hit) => hit.score >= minVectorScore);
    return reciprocalRankFusion(
      [
        { name: 'vector', hits: relevantVector },
        { name: 'keyword', hits: keywordHits },
      ],
      limit,
    );
  }
}
