import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module';
import { DemoService } from './demo.service';

/** Sample documents and a read-only account for a public demo. Off unless DEMO_* is set. */
@Module({
  imports: [DocumentsModule],
  providers: [DemoService],
})
export class DemoModule {}
