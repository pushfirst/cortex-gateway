import { Module } from '@nestjs/common';
import { DatabaseModule } from '../../database/database.module';
import { BenchmarkCampaignController } from './benchmark-campaign.controller';
import { BenchmarkController } from './benchmark.controller';
import { BenchmarkDashboardController } from './benchmark-dashboard.controller';
import { BenchmarkDraftService } from './benchmark-draft.service';
import { BenchmarkGatewayStore } from './benchmark-gateway-store.service';
import { BenchmarkService } from './benchmark.service';
import { BenchmarkSocketHub } from './benchmark-socket-hub.service';

@Module({
  imports: [DatabaseModule],
  controllers: [BenchmarkController, BenchmarkCampaignController, BenchmarkDashboardController],
  providers: [BenchmarkService, BenchmarkDraftService, BenchmarkGatewayStore, BenchmarkSocketHub],
  exports: [BenchmarkService, BenchmarkSocketHub]
})
export class BenchmarkModule {}
