import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Pool } from "pg";

@Injectable()
export class PostgresService implements OnModuleInit, OnModuleDestroy {
  private client: Pool | null = null;
  private ready = false;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    if (!this.isEnabled()) return;
    this.client = new Pool({ connectionString: this.config.get<string>("database.postgresUrl") });
    try {
      await this.client.query("SELECT 1");
      this.ready = true;
    } catch {
      this.ready = false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.client) {
      await this.client.end();
    }
    this.ready = false;
  }

  isEnabled(): boolean {
    return this.config.get<string>("database.backend", "sqlite") === "postgres";
  }

  isReady(): boolean {
    return this.ready && this.client !== null;
  }

  pool(): Pool {
    if (!this.client) throw new Error("Postgres database is not initialized.");
    return this.client;
  }
}
