import "reflect-metadata";
import helmet from "helmet";
import { ValidationPipe } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { ConfigService } from "@nestjs/config";
import type { NextFunction, Request, Response } from "express";
import { AppModule } from "./app.module";
import { BenchmarkSocketHub } from "./modules/benchmark/benchmark-socket-hub.service";

function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw || raw.trim() === "") {
    return ["http://127.0.0.1:3000", "http://localhost:3000"];
  }
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  app.use(helmet({ crossOriginResourcePolicy: false }));
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true
    })
  );

  const config = app.get(ConfigService);
  app.enableCors({
    origin: parseCorsOrigins(config.get<string>("gateway.corsOrigins")),
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Accept", "x-cortex-benchmark-session"],
    credentials: false
  });

  const benchmarkSocketHub = app.get(BenchmarkSocketHub);
  benchmarkSocketHub.attach(app.getHttpServer());
  const port = config.get<number>("gateway.port", 8080);
  const host = config.get<string>("gateway.host", "0.0.0.0");
  await app.listen(port, host);
}

void bootstrap();



