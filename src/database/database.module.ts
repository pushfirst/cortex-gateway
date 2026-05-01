import { Global, Module } from "@nestjs/common";
import { PostgresService } from "./postgres.service";
import { SqliteService } from "./sqlite.service";

@Global()
@Module({
  providers: [SqliteService, PostgresService],
  exports: [SqliteService, PostgresService]
})
export class DatabaseModule {}
