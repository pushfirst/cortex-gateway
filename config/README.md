# Config

`gateway.example.toml` is retained as a human-readable reference for the intended production-facing control surface:

- auth
- tenancy
- rate limits
- admission limits
- secret-envelope provider selection
- audit sink selection
- internal fan-out targets

The NestJS service is environment-driven at runtime. Do not store real provider keys, tenant secrets, PEM files, or static auth tokens in committed config.
