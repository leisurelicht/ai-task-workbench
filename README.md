# AI Task Workbench

A compact workbench for tracking development tasks, project flow, dependencies, parent/child tasks, review, acceptance and delivery. The interface is Chinese-first, with English category labels.

## Run locally

Use Node.js 24 (including `node:sqlite`) and Bash. No package installation or service account is needed for the included demo and core tests.

```sh
npm test
npm run build
npm run validate
npm run demo
```

Open http://127.0.0.1:4178 in your browser. The demo uses only invented examples and an in-memory SQLite database. It listens exclusively on loopback, exposes read-only GET routes, denies external origins and mutations, and does not connect to any production service. Stop it with Ctrl+C; its data disappear. It is not a production authentication system.

The optional browser-oriented fixture tests are in `scripts/check-filter-layout.mjs` and the reader/relations scripts. They require a separately provisioned Playwright runtime and matching browser executable; they do not contact a production board. Core tests above do not require them.

## Features and limits

- Work/personal scope, task type labels, project flow, task relationships, filtered lists and task details.
- Paginated task history, explicit dependency and parent/child relationships, versioned operations and start receipts.
- Owner-gated suggestions and optional priority ordering.
- Optional bounded coordinator observations are distinct from task stage. By default, actual runtime and role evidence are unavailable and must be displayed as unverified. The included source does not connect to live agent telemetry, run agents, approve requests automatically, or delete external tasks or conversations.
- Approval references are not an authorization. Any external action must still follow that application's original approval flow.

## Deployment

The worker expects a D1-compatible `DB` binding and a **trusted, private authenticated hosting platform**. Apply migrations in `drizzle/` in ascending order to a new database. The first authenticated board read initializes an empty board. Build output is under `dist/`; the hosting manifest intentionally contains no deployment identity.

**Do not expose the worker directly to public HTTP traffic.** Its `oai-authenticated-user-id` header is assumed to have been injected by a trusted authentication boundary, never supplied by a browser or arbitrary client. A deployment must restrict access to the private board, strip any client-supplied identity headers, inject a verified principal, enforce authorization on every protected route (including MCP), and independently test the boundary. No general-purpose login server or multi-tenant authorization layer is bundled. This reference application is not a turnkey public multi-user service.

Owner-specific settings such as `IDEAS_OWNER_SHA256` are not included. `PRIORITY_MODE` and `COORDINATOR_OBSERVATION_EPOCH` must remain unset unless their owner-bound behavior and trusted integrations have been separately verified. Never commit owner identifiers, deployment credentials, real board records, or local databases. No real runtime reader is configured in this edition.

## 中文说明

这是一个用于开发任务、状态流转、依赖关系、主子任务、审核验收与交付记录的轻量工作台。运行 `npm run demo` 可查看纯合成的本地示例，不能修改任务，也不会连接真实服务。运行 `npm test` 可执行核心合成回归。

正式部署需要可信身份认证边界、私有访问控制及空数据库；不能把浏览器提供的身份请求头当作已认证身份。真实运行会话与角色信息未接入时，界面只显示待核实；审批也不能由看板代替。此发行不含任何真实任务、设备、历史、账号或部署配置。

## License

MIT. Runtime and optional third-party tools retain their own licenses.
