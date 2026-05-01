import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

@Entity({ name: 'benchmark_requests', schema: 'gateway' })
export class GatewayBenchmarkRequestEntity {
  @PrimaryColumn('text')
  benchmark_id!: string;

  @Column('text', { nullable: true })
  campaign_id!: string | null;

  @Column('text')
  suite_id!: string;

  @Column('text')
  suite_name!: string;

  @Column('text', { nullable: true })
  run_id!: string | null;

  @Column('text')
  trace_id!: string;

  @Column('text', { nullable: true })
  tenant_id!: string | null;

  @Column('text', { nullable: true })
  session_id!: string | null;

  @Column('text')
  request_type!: 'single_suite' | 'campaign';

  @Column('text')
  status!: string;

  @Column('jsonb', { default: {} })
  metadata!: Record<string, unknown>;

  @CreateDateColumn({ type: 'timestamptz' })
  created_at!: Date;

  @UpdateDateColumn({ type: 'timestamptz' })
  updated_at!: Date;
}
