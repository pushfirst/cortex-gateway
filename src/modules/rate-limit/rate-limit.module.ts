import { Module } from "@nestjs/common";
import { RATE_LIMITER } from "../../common/tokens";
import { InMemoryRateLimiter } from "./in-memory-rate-limiter";

@Module({
  providers: [InMemoryRateLimiter, { provide: RATE_LIMITER, useExisting: InMemoryRateLimiter }],
  exports: [RATE_LIMITER]
})
export class RateLimitModule {}
