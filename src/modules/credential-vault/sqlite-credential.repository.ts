import { Inject, Injectable } from "@nestjs/common";
import { CREDENTIAL_REPOSITORY, SECRET_CIPHER } from "../../common/tokens";
import { SqliteService } from "../../database/sqlite.service";
import { SecretCipher } from "../secret-envelope/secret-envelope.types";
import { CredentialReference, CredentialRepository } from "./credential.types";

interface CredentialRow {
  tenant_id: string;
  provider: string;
  key_name: string;
  is_default: number;
}

@Injectable()
export class SqliteCredentialRepository implements CredentialRepository {
  constructor(
    private readonly sqlite: SqliteService,
    @Inject(SECRET_CIPHER) private readonly cipher: SecretCipher
  ) {}

  put(input: Parameters<CredentialRepository["put"]>[0]): CredentialReference {
    const reference = {
      tenantId: input.tenant.tenantId,
      provider: input.provider,
      keyName: input.keyName
    };
    const envelope = this.cipher.encrypt(input.plaintext, {
      tenantId: reference.tenantId,
      provider: reference.provider,
      keyName: reference.keyName
    });
    this.sqlite
      .connection()
      .prepare(
        `
        INSERT OR REPLACE INTO credentials (tenant_id, provider, key_name, envelope_json, is_default)
        VALUES (?, ?, ?, ?, ?)
      `
      )
      .run(reference.tenantId, reference.provider, reference.keyName, JSON.stringify(envelope), input.isDefault ? 1 : 0);
    return reference;
  }

  findReference(input: Parameters<CredentialRepository["findReference"]>[0]): CredentialReference | null {
    const db = this.sqlite.connection();
    let row: CredentialRow | undefined;
    if (input.provider && input.keyName) {
      row = db
        .prepare(
          `
          SELECT tenant_id, provider, key_name, is_default
          FROM credentials
          WHERE tenant_id = ? AND provider = ? AND key_name = ?
        `
        )
        .get(input.tenant.tenantId, input.provider, input.keyName) as CredentialRow | undefined;
    } else {
      row = db
        .prepare(
          `
          SELECT tenant_id, provider, key_name, is_default
          FROM credentials
          WHERE tenant_id = ? AND (? IS NULL OR provider = ?) AND is_default = 1
          ORDER BY created_at DESC
          LIMIT 1
        `
        )
        .get(input.tenant.tenantId, input.provider ?? null, input.provider ?? null) as CredentialRow | undefined;
    }
    if (!row) return null;
    return { tenantId: row.tenant_id, provider: row.provider, keyName: row.key_name };
  }
}

export const credentialRepositoryProvider = {
  provide: CREDENTIAL_REPOSITORY,
  useExisting: SqliteCredentialRepository
};
