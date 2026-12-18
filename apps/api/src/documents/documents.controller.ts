import {
  ArgumentsHost,
  BadRequestException,
  Catch,
  ConflictException,
  Controller,
  ExceptionFilter,
  PayloadTooLargeException,
  Query,
  UseFilters,
  Delete,
  Get,
  HttpCode,
  Inject,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  UploadedFiles,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { APP_CONFIG, AppConfig } from '../config';
import { AdminGuard } from '../common/admin.guard';
import { IngestionService, UploadedFile } from '../ingestion/ingestion.service';
import { detectKind, UnsupportedFileError } from '../ingestion/parsers';
import { STORE, Store } from '../store/types';

const MAX_FILES_PER_UPLOAD = 10;
const UNANSWERED_WINDOW_DAYS = 7;

/** Multer stops an over-size file with a bare "File too large"; say the limit instead. */
@Catch(PayloadTooLargeException)
@Injectable()
export class FileTooLargeFilter implements ExceptionFilter {
  private readonly maxMb: number;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    this.maxMb = config.upload.maxMb;
  }

  catch(_error: PayloadTooLargeException, host: ArgumentsHost) {
    host
      .switchToHttp()
      .getResponse()
      .status(413)
      .json({
        statusCode: 413,
        message: `This file is larger than ${this.maxMb} MB, the most Docent takes. Split it into smaller files, or save a smaller copy.`,
      });
  }
}

type DuplicateChoice = 'ask' | 'replace' | 'keep';

@Controller('api/documents')
@UseGuards(AdminGuard)
export class DocumentsController {
  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(STORE) private readonly store: Store,
    private readonly ingestion: IngestionService,
  ) {}

  /**
   * Accepts up to 10 files in the multipart field "files". Indexing continues in the background.
   * Each file is checked on its own: good files are added and bad ones come back in `rejected`
   * with the reason, so one wrong file never blocks the rest. The console sends one file per
   * request, to show progress for each.
   *
   * ?onDuplicate=ask (default) answers 409 when a file with the same name is already there;
   * replace swaps it once the new copy is ready; keep adds the new copy next to the old one.
   */
  @Post()
  @UseFilters(FileTooLargeFilter)
  @UseInterceptors(FilesInterceptor('files', MAX_FILES_PER_UPLOAD))
  async upload(@UploadedFiles() files: UploadedFile[] | undefined, @Query('onDuplicate') onDuplicate?: string) {
    if (!files || files.length === 0) {
      throw new BadRequestException('Attach at least one file in the "files" field');
    }
    const choice: DuplicateChoice = onDuplicate === 'replace' || onDuplicate === 'keep' ? onDuplicate : 'ask';
    const botId = this.config.bot.id;
    const maxMb = this.config.upload.maxMb;
    const existing = await this.store.listDocuments(botId);
    const documents = [];
    const rejected: { filename: string; message: string; duplicateOf?: string }[] = [];

    for (const file of files) {
      if (file.size > maxMb * 1024 * 1024) {
        rejected.push({
          filename: file.originalname,
          message: `${file.originalname} is larger than ${maxMb} MB, the most Docent takes. Split it into smaller files.`,
        });
        continue;
      }
      try {
        detectKind(file.originalname, file.mimetype);
      } catch (error) {
        if (!(error instanceof UnsupportedFileError)) throw error;
        rejected.push({ filename: file.originalname, message: error.message });
        continue;
      }
      const same = existing.find((doc) => doc.filename.toLowerCase() === file.originalname.toLowerCase());
      if (same && choice === 'ask') {
        rejected.push({
          filename: file.originalname,
          message: `${file.originalname} is already in your documents.`,
          duplicateOf: same.id,
        });
        continue;
      }
      documents.push(await this.ingestion.ingest(file, choice === 'replace' ? same?.id : undefined));
    }

    if (documents.length === 0) {
      const first = rejected[0];
      const body = { statusCode: 400, message: rejected.map((r) => r.message), rejected };
      if (first?.duplicateOf && rejected.length === 1) {
        throw new ConflictException({ ...body, statusCode: 409, duplicateOf: first.duplicateOf });
      }
      throw new BadRequestException(body);
    }
    return { documents, rejected };
  }

  @Get()
  async list() {
    const botId = this.config.bot.id;
    const [documents, unanswered] = await Promise.all([
      this.store.listDocuments(botId),
      // Grouped and counted, so "asked 4 times" shows which gap to fill first.
      this.store.listUnanswered(botId, new Date(Date.now() - UNANSWERED_WINDOW_DAYS * 86_400_000), 10),
    ]);
    return { documents, unanswered };
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string) {
    const doc = await this.store.getDocument(this.config.bot.id, id);
    if (!doc) throw new NotFoundException('Document not found');
    return doc;
  }

  /** The document's passages in reading order, for the document viewer. */
  @Get(':id/passages')
  async passages(@Param('id', ParseUUIDPipe) id: string) {
    const botId = this.config.bot.id;
    const doc = await this.store.getDocument(botId, id);
    if (!doc) throw new NotFoundException('Document not found');
    return { document: doc, passages: await this.store.listPassages(botId, id) };
  }

  @Post(':id/reindex')
  async reindex(@Param('id', ParseUUIDPipe) id: string) {
    const doc = await this.ingestion.reindex(this.config.bot.id, id);
    if (!doc) throw new NotFoundException('Document not found');
    return doc;
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    const deleted = await this.store.deleteDocument(this.config.bot.id, id);
    if (!deleted) throw new NotFoundException('Document not found');
  }
}
