import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { RATE_LIMITER } from "../../common/tokens";
import { RedisModule } from "../../infra/redis/redis.module";
import { RedisService } from "../../infra/redis/redis.service";
import { InMemoryRateLimiter } from "./in-memory-rate-limiter";
import { RedisRateLimiter } from "./redis-rate-limiter";

@Module({
  imports: [RedisModule],
  providers: [
    InMemoryRateLimiter,
    RedisRateLimiter,
    {
      provide: RATE_LIMITER,
      inject: [ConfigService, RedisService, InMemoryRateLimiter, RedisRateLimiter],
      useFactory: (
        config: ConfigService,
        redis: RedisService,
        inMemory: InMemoryRateLimiter,
        redisRateLimiter: RedisRateLimiter
      ) => {
        return config.get<boolean>("redis.enabled", false) ? redisRateLimiter : inMemory;
      }
    }
  ],
  exports: [RATE_LIMITER]
})
export class RateLimitModule {}
