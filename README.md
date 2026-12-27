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

The dependency-free `npm test` runs the core synthetic suites without launching a browser. The separate browser fixtures require a locally provisioned Playwright runtime and matching browser executable. They intercept requests and use invented records; never point them at a production board. The narrow-layout suite checks 320–390 px touch layouts at normal and 200% zoom, responsive stage filters, keyboard focus, and the absence of storage writes. The record-change suite checks that the overview summarizes increases in verified visible task history only within the current viewing session, separately from registered project events, without inferring running status or persisting a new baseline.

```sh
BROWSER=chrome npm run test:browser
BROWSER=firefox npm run test:browser
BROWSER=webkit npm run test:browser
```

`BROWSER=chromium` may be used for a provisioned Playwright Chromium build; the default is installed Chrome. If Playwright is not resolvable as a local module, set `PLAYWRIGHT_CORE` to your own installed module entry point. No browser or driver is bundled and these commands do not install one. The public migration tests use invented legacy-schema rows and stored synthetic receipts. They do not distribute or load historical private Worker snapshots; comparison against those historical implementations is outside this public suite.

## Features and limits

- Work/personal scope, independent temporary browsing and persistent focus, compact labelled cards, project flow, task relationships, filtered lists and task details.
- Evidence-aware phase, request receipt, execution and delivery displays; unknown states remain unknown, not zero or confirmed success. Precise task IDs, readable history intervals, and source-preserving keyboard navigation.
- Paginated task history, explicit dependency and parent/child relationships, versioned operations and start receipts.
- Owner-gated suggestions and optional priority ordering. Reversible, owner-gated project archive/restore retains original tasks, histories, receipts, and dependency protection. Archiving is not physical deletion and does not automatically restart work.
- Optional bounded coordinator observations are distinct from task stage. By default, actual runtime and role evidence are unavailable and must be displayed as unverified. The included source does not connect to live agent telemetry, run agents, approve requests automatically, or delete external tasks or conversations.
- Approval references are not an authorization. Any external action must still follow that application's original approval flow.

## Deployment

The worker expects a D1-compatible `DB` binding and a **trusted, private authenticated hosting platform**. Apply the migrations in `drizzle/` in ascending order to a new database. Existing deployments should independently verify schema compatibility, backup/restore and the new archive guards before applying additional migrations. The first authenticated board read initializes an empty board. Build output is under `dist/`; the hosting manifest intentionally contains no deployment identity.

**Do not expose the worker directly to public HTTP traffic.** Its `oai-authenticated-user-id` header is assumed to have been injected by a trusted authentication boundary, never supplied by a browser or arbitrary client. A deployment must restrict access to the private board, strip any client-supplied identity headers, inject a verified principal, enforce authorization on every protected route (including MCP), and independently test the boundary. No general-purpose login server or multi-tenant authorization layer is bundled. This reference application is not a turnkey public multi-user service. Public source availability does not authorize making a deployed board public.

Owner-specific settings such as `IDEAS_OWNER_SHA256` are not included. `PRIORITY_MODE` and `COORDINATOR_OBSERVATION_EPOCH` must remain unset unless their owner-bound behavior and trusted integrations have been separately verified. Never commit owner identifiers, deployment credentials, real board records, or local databases. No real runtime reader is configured in this edition.

## 中文说明

这是一个用于开发任务、状态流转、依赖关系、主子任务、审核验收与交付记录的轻量工作台。运行 `npm run demo` 可查看纯合成的本地示例，不能修改任务，也不会连接真实服务。运行 `npm test` 可执行核心合成回归。

新版包含临时工作／个人查看与持久关注分离、紧凑任务卡、历史证据与当前状态区分、阅读器定位返回和可恢复项目归档。归档不删除原任务，也不解锁依赖或自动启动。正式部署需要可信身份认证边界、私有访问控制及经过验证的数据库迁移；不能把浏览器提供的身份请求头当作已认证身份。真实运行会话与角色信息未接入时，界面只显示待核实；审批也不能由看板代替。此发行不含任何真实任务、设备、历史、账号或部署配置。浏览器合成回归需自行提供 Playwright 和对应浏览器，可执行 `npm run test:browser`。

## License

MIT. Runtime and optional third-party tools retain their own licenses.
