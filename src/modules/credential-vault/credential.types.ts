import { TenantContext } from "../tenancy/tenancy.types";

export interface CredentialReference {
  tenantId: string;
  provider: string;
  keyName: string;
}

export interface CredentialRepository {
  put(input: {
    tenant: TenantContext;
    provider: string;
    keyName: string;
    plaintext: string;
    isDefault?: boolean;
  }): CredentialReference;

  findReference(input: {
    tenant: TenantContext;
    provider?: string;
    keyName?: string;
  }): CredentialReference | null;
}
