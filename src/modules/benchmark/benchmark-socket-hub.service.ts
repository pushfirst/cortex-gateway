import { Injectable } from '@nestjs/common';
import type { Server as HttpServer, IncomingMessage } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';

@Injectable()
export class BenchmarkSocketHub {
  private readonly server = new WebSocketServer({ noServer: true });
  private readonly subscribers = new Map<string, Set<WebSocket>>();
  private readonly history = new Map<string, Array<Record<string, unknown>>>();
  private attached = false;

  constructor() {
    this.server.on('connection', (socket: WebSocket, request: IncomingMessage, runId: string) => {
      const peers = this.subscribers.get(runId) ?? new Set<WebSocket>();
      peers.add(socket);
      this.subscribers.set(runId, peers);

      const backlog = this.history.get(runId) ?? [];
      for (const event of backlog) {
        socket.send(JSON.stringify(event));
      }

      socket.on('close', () => {
        const current = this.subscribers.get(runId);
        if (!current) return;
        current.delete(socket);
        if (current.size === 0) {
          this.subscribers.delete(runId);
        }
      });
    });
  }

  attach(httpServer: HttpServer): void {
    if (this.attached) return;
    this.attached = true;

    httpServer.on('upgrade', (request, socket, head) => {
      const url = new URL(request.url ?? '/', 'http://localhost');
      const match = url.pathname.match(/^\/v1\/bench\/runs\/([^/]+)\/ws$/);
      if (!match) return;
      const runId = decodeURIComponent(match[1]);
      this.server.handleUpgrade(request, socket, head, (client) => {
        this.server.emit('connection', client, request, runId);
      });
    });
  }

  publish(runId: string, event: Record<string, unknown>): void {
    const nextHistory = [...(this.history.get(runId) ?? []), event].slice(-500);
    this.history.set(runId, nextHistory);

    const peers = this.subscribers.get(runId);
    if (!peers) return;
    const payload = JSON.stringify(event);
    for (const peer of peers) {
      if (peer.readyState === WebSocket.OPEN) {
        peer.send(payload);
      }
    }
  }
}
