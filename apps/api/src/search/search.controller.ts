import { BadRequestException, Controller, Get, Inject, Query, UseGuards } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config';
import { AdminGuard } from '../common/admin.guard';
import { SearchService } from './search.service';

/** Shows what retrieval returns for a question. Used by the eval script and for debugging. */
@Controller('api/search')
@UseGuards(AdminGuard)
export class SearchController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly search: SearchService,
  ) {}

  @Get()
  async find(@Query('q') q?: string, @Query('limit') limit?: string) {
    const query = q?.trim();
    if (!query) throw new BadRequestException('Add a question as ?q=');
    const max = Math.min(Math.max(Number(limit) || this.config.retrieval.topK, 1), 50);
    const hits = await this.search.search(this.config.bot.id, query, max);
    return hits.map(({ chunkId, documentId, filename, page, text, fusedScore, foundBy }) => ({
      chunkId,
      documentId,
      filename,
      page,
      text,
      score: Number(fusedScore.toFixed(5)),
      foundBy,
    }));
  }
}
