import { Module } from "@nestjs/common";
import { FANOUT_ROUTER } from "../../common/tokens";
import { StaticFanoutRouter } from "./static-fanout.router";

@Module({
  providers: [StaticFanoutRouter, { provide: FANOUT_ROUTER, useExisting: StaticFanoutRouter }],
  exports: [FANOUT_ROUTER, StaticFanoutRouter]
})
export class FanoutModule {}
