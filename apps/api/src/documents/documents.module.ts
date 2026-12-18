import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { AiModule } from '../ai/ai.module';
import { APP_CONFIG, AppConfig } from '../config';
import { IngestionService } from '../ingestion/ingestion.service';
import { DocumentsController } from './documents.controller';

@Module({
  imports: [
    AiModule,
    // Files stay in memory: free hosts have no lasting disk, and the text is saved to the database.
    MulterModule.registerAsync({
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => ({
        storage: memoryStorage(),
        limits: { fileSize: config.upload.maxMb * 1024 * 1024 + 1, files: 10 },
      }),
    }),
  ],
  controllers: [DocumentsController],
  providers: [IngestionService],
  exports: [IngestionService],
})
export class DocumentsModule {}
