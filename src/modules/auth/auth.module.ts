import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { AUTH_PROVIDER } from "../../common/tokens";
import { RedisModule } from "../../infra/redis/redis.module";
import { VaultModule } from "../../infra/vault/vault.module";
import { AuthCacheService } from "./auth-cache.service";
import { StaticTokenAuthProvider } from "./static-token-auth.provider";
import { TrustedLocalAuthProvider } from "./trusted-local-auth.provider";

@Module({
  imports: [RedisModule, VaultModule],
  providers: [
    AuthCacheService,
    StaticTokenAuthProvider,
    TrustedLocalAuthProvider,
    {
      provide: AUTH_PROVIDER,
      inject: [ConfigService, StaticTokenAuthProvider, TrustedLocalAuthProvider],
      useFactory: (
        config: ConfigService,
        staticToken: StaticTokenAuthProvider,
        trustedLocal: TrustedLocalAuthProvider
      ) => {
        return config.get<string>("auth.mode") === "trusted_local" ? trustedLocal : staticToken;
      }
    }
  ],
  exports: [AUTH_PROVIDER]
})
export class AuthModule {}
