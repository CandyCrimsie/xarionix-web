# Модель безопасности Console

```mermaid
flowchart TB
  subgraph Untrusted[Browser boundary]
    UI[Console · tokens in memory]
    Package[Untrusted xpkg bytes / metadata]
  end
  UI -->|public PKCE client| KC[Trusted configured Keycloak issuer]
  UI -->|Bearer only to Core origin/path| API[Core authorization boundary]
  Package -->|raw bounded upload| API
  API --> Verify[Signature / namespace trust / compatibility / generation]
  API --> DB[Core transactions + audit]
  Operator[Separate trusted installation executor] --> DB
  Agent[Independent deployment principal] --> API
  Agent --> Runtime[Dedicated rootless engine]
```

Принципы:

- JWT roles не дают Platform Admin или company permissions. Authority — Core DB/RBAC/MFA.
- Memory-only User store; только theme preference persistent. OIDC transaction state не считается пользовательской сессией и не содержит token response.
- Auth header ставится только на помеченные Core requests с совпадающим origin и разрешённым API path. Health и сторонние запросы не получают Bearer.
- No wildcard credentialed CORS. Console использует same-origin proxy; token endpoint public client ограничивается точным Keycloak web origin.
- No eval, remote package import, innerHTML, bypassSecurityTrustHtml, unsafe script CSP или произвольный route из package.
- Server errors нормализуются; input/ctx/stack/payload не печатаются. Request ID ограничен безопасным алфавитом.
- Mutations не retry автоматически. Одобрение связано с показанным digest и версиями; fresh MFA не повторяет старую операцию.
- Logout/company switch отменяют старые запросы и очищают stores. UUID отделён от numeric ERP contracts.
- При блокировке текущего user Core сессия закрывается. 403 отзывает локальную permission capability; следующая route validation перечитывает её.
- Private keys, deployment secret, credentials broker, module DB passwords и Docker socket отсутствуют в frontend.

Проверки: `console:lint` (format + TypeScript AST boundary rules), `console:bundle-check`, `console:security`, Vitest и real Keycloak/Core browser integration. GitLab Gitleaks сканирует history с redact. Ни исходники, ни audit data не отправляются внешним AI/security services.

## Проверка зависимостей

GitLab проверяет весь lockfile и отдельно production-зависимости. High и critical блокируют pipeline. Spartan NG используется через `@spartan-ng/brain` и компоненты из `libs/ui`. Генератор `@spartan-ng/cli` исключён из install graph после истечения временного исключения для его Zod 3.

В lockfile закреплены `cross-spawn` 7.1.1 и `tar` 8.0.2 для инструментов сборки. Обе версии проверяются на Node 22 через штатную сборку образа Web. Исключения для этих пакетов отсутствуют.

## Test infrastructure

CI Docker job использует только разрешённый pinned rootless DinD service over TLS. Controller получает socket **этого job daemon**, а не VM/system Docker. Нет Runner registration/config changes. Frontend jobs не запускаются на native `runtime-rootless` shell Runner.

Core clone ограничен CI_JOB_TOKEN allowlist и pinned baseline. Credentials Git clone не копируются во внутренний controller. Fixture секреты случайны, хранятся в private temp dir, не передаются браузеру как public config и не включаются в artifacts.

Playwright traces/videos/raw failure snapshots исключены из CI artifacts: они могли бы содержать одноразовое приглашение или OAuth transaction. Safe reporter публикует test identity/status/duration в JUnit. Доверенный operator test использует отдельную SQL role и реальный CLI; никакого HTTP apply endpoint не добавлено.
