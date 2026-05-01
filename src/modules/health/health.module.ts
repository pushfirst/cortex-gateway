import { Module } from "@nestjs/common";
import { FanoutModule } from "../fanout/fanout.module";
import { RedisModule } from "../../infra/redis/redis.module";
import { HealthController } from "./health.controller";

@Module({
  imports: [FanoutModule, RedisModule],
  controllers: [HealthController]
})
export class HealthModule {}
