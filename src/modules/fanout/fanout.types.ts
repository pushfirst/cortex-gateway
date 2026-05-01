export interface GatewayTarget {
  name: string;
  kind: "mcp" | "bench" | "reporting";
  url: string;
  runUrl?: string;
  enabled: boolean;
}

export interface FanoutRouter {
  resolve(targetName: string): GatewayTarget;
}
