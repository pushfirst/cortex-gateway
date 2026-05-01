import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { CallerContext } from "./auth.types";
import { RedisService } from "../../infra/redis/redis.service";

@Injectable()
export class AuthCacheService {
  constructor(
    private readonly config: ConfigService,
    private readonly redis: RedisService
  ) {}

  async get(token: string): Promise<CallerContext | null> {
    if (!this.redis.isEnabled() || !this.redis.isReady()) return null;
    const key = this.redis.key(["auth", "token", token]);
    const payload = await this.redis.get(key);
    return payload ? (JSON.parse(payload) as CallerContext) : null;
  }

  async set(token: string, caller: CallerContext): Promise<void> {
    if (!this.redis.isEnabled() || !this.redis.isReady()) return;
    const key = this.redis.key(["auth", "token", token]);
    await this.redis.set(
      key,
      JSON.stringify(caller),
      this.config.get<number>("redis.authCacheTtlSeconds", 300)
    );
  }
}
