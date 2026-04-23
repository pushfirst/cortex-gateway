import { Module } from "@nestjs/common";
import { SecretEnvelopeModule } from "../secret-envelope/secret-envelope.module";
import { SqliteCredentialRepository, credentialRepositoryProvider } from "./sqlite-credential.repository";

@Module({
  imports: [SecretEnvelopeModule],
  providers: [SqliteCredentialRepository, credentialRepositoryProvider],
  exports: [credentialRepositoryProvider]
})
export class CredentialVaultModule {}
