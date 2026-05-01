import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { USAGE_TRACKER } from "../../common/tokens";
import { RedisModule } from "../../infra/redis/redis.module";
import { RedisService } from "../../infra/redis/redis.service";
import { NoopUsageTracker } from "./noop-usage-tracker";
import { RedisUsageTracker } from "./redis-usage-tracker";

@Module({
  imports: [RedisModule],
  providers: [
    NoopUsageTracker,
    RedisUsageTracker,
    {
      provide: USAGE_TRACKER,
      inject: [ConfigService, RedisService, NoopUsageTracker, RedisUsageTracker],
      useFactory: (
        config: ConfigService,
        _redis: RedisService,
        noop: NoopUsageTracker,
        tracker: RedisUsageTracker
      ) => {
        return config.get<boolean>("quota.enabled", false) && config.get<boolean>("redis.enabled", false) ? tracker : noop;
      }
    }
  ],
  exports: [USAGE_TRACKER]
})
export class UsageModule {}
