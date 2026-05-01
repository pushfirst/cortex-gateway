import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createClient, RedisClientType } from "redis";

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: RedisClientType | null = null;
  private ready = false;

  constructor(private readonly config: ConfigService) {}

  async onModuleInit(): Promise<void> {
    if (!this.isEnabled()) return;
    const url = this.config.get<string>("redis.url");
    if (!url) return;
    this.client = createClient({
      url,
      socket: { connectTimeout: this.config.get<number>("redis.connectTimeoutMs", 3000) }
    });
    this.client.on("error", (error) => {
      this.ready = false;
      this.logger.warn(`${String(error)}`);
    });
    this.client.on("ready", () => {
      this.ready = true;
    });
    try {
      await this.client.connect();
      this.ready = this.client.isReady;
    } catch (error) {
      this.ready = false;
      this.logger.warn(`${String(error)}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (!this.client) return;
    try {
      await this.client.quit();
    } catch {
      this.client.disconnect();
    }
    this.ready = false;
  }

  isEnabled(): boolean {
    return this.config.get<boolean>("redis.enabled", false);
  }

  isReady(): boolean {
    return this.ready && this.client?.isReady === true;
  }

  key(parts: string[]): string {
    const prefix = this.config.get<string>("redis.keyPrefix", "cortex-gateway");
    return [prefix, ...parts].join(":");
  }

  async get(key: string): Promise<string | null> {
    if (!this.client || !this.isReady()) return null;
    return this.client.get(key);
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    if (!this.client || !this.isReady()) return;
    if (ttlSeconds && ttlSeconds > 0) {
      await this.client.set(key, value, { EX: ttlSeconds });
      return;
    }
    await this.client.set(key, value);
  }

  async incrementWithWindow(key: string, ttlSeconds: number): Promise<number | null> {
    if (!this.client || !this.isReady()) return null;
    const count = await this.client.incr(key);
    if (count === 1) {
      await this.client.expire(key, ttlSeconds);
    }
    return count;
  }

  async incrementBy(key: string, delta: number, ttlSeconds: number): Promise<number | null> {
    if (!this.client || !this.isReady()) return null;
    const count = await this.client.incrByFloat(key, delta);
    const ttl = await this.client.ttl(key);
    if (ttl < 0) {
      await this.client.expire(key, ttlSeconds);
    }
    return Number.parseFloat(count);
  }

  async recordSlidingWindowHit(
    key: string,
    options: { nowMs: number; windowMs: number }
  ): Promise<{ count: number; oldestTimestampMs?: number } | null> {
    if (!this.client || !this.isReady()) return null;

    const { nowMs, windowMs } = options;
    const minScore = nowMs - windowMs;
    const member = `${nowMs}:${Math.random().toString(36).slice(2, 10)}`;
    const pipeline = this.client.multi();
    pipeline.zRemRangeByScore(key, 0, minScore);
    pipeline.zAdd(key, { score: nowMs, value: member });
    pipeline.zCard(key);
    pipeline.zRangeWithScores(key, 0, 0);
    pipeline.pExpire(key, windowMs + 5_000);
    const results = await pipeline.exec();
    if (!results) return null;

    const count = Number(results[2]);
    const oldestResult = results[3] as Array<{ score: number; value: string }> | undefined;
    const oldest = oldestResult && oldestResult.length > 0 ? oldestResult[0] : undefined;
    return {
      count,
      oldestTimestampMs: oldest?.score
    };
  }
}
