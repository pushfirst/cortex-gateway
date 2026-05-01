import { Column, Entity, PrimaryColumn } from 'typeorm';

@Entity({ name: 'structured_logs', schema: 'gateway' })
export class GatewayStructuredLogEntity {
  @PrimaryColumn('text')
  log_id!: string;

  @Column('timestamptz')
  timestamp!: Date;

  @Column('text')
  level!: string;

  @Column('text')
  service!: string;

  @Column('text')
  event_type!: string;

  @Column('text')
  message!: string;

  @Column('text')
  trace_id!: string;

  @Column('text', { nullable: true })
  benchmark_id!: string | null;

  @Column('text', { nullable: true })
  suite_id!: string | null;

  @Column('text', { nullable: true })
  suite_name!: string | null;

  @Column('text', { nullable: true })
  run_id!: string | null;

  @Column('text', { nullable: true })
  tenant_id!: string | null;

  @Column('text', { nullable: true })
  campaign_id!: string | null;

  @Column('text', { nullable: true })
  status!: string | null;

  @Column('jsonb', { default: {} })
  metadata!: Record<string, unknown>;
}
