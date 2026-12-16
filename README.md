## Интерфейсы модулей 6C.2

Обычные декларативные страницы работают без сайта ресурсов. Для запуска Angular-приложения издателя
изучите [границы изоляции](docs/custom-ui-isolation.md), [настройку отдельного сайта](docs/custom-ui-deployment.md),
[SDK](docs/module-frontend-sdk.md) и [сборку подписанного примера](docs/custom-ui-development.md).
Проверки Chromium выполняются через `node scripts/custom-ui-isolation.mjs` и
`node scripts/custom-bridge-browser.mjs`. Сквозная проверка с PostgreSQL требует отдельного rootless Linux.

## Sprint 6B — единый Web

Sprint 6C.1 добавляет [динамическую навигацию](docs/module-ui-navigation.md)
и [декларативный renderer](docs/module-ui-renderer.md) для подписанных модулей Core.

Основной `npm start` / `npm run build` использует одну OIDC-оболочку Xarionix.
Администрирование встроено в `/admin`; отдельный порт Console не требуется.
Карта и адреса подключаются к той же Keycloak session через opt-in verified ERP
adapter и явные operator bindings. Сохранённый ERP target служит миграции остальных
исторических workflow и regression tests. Данные автоматически не связываются.

- [Архитектура и аудит](docs/unified-web-architecture.md)
- [Вход и права](docs/unified-web-authentication.md)
- [Миграция и production routing](docs/unified-web-migration.md)

# XarionixWeb

## Xarionix Platform Console · Sprint 5

Историческое разделение Sprint 5 заменено общей оболочкой Sprint 6B:

| Приложение | Разработка | Production build | API/auth |
|---|---|---|---|
| Единый Xarionix Web | `npm start` · порт 4200 | `npm run build` | Core `/core-api/**`, UUID, Keycloak PKCE |
| Совместимая Console | `npm run console:start` | `npm run console:build` | Та же оболочка и маршруты; не второй production entry point |
| Сохранённая ERP | отдельный `xarionix-erp-legacy` target | `npm run erp:legacy:build` | Прежние ERP contracts и старые клиенты; карта в общей оболочке использует отдельный OIDC adapter |

Общие feature pages сохраняют управление компаниями, участниками, сотрудниками, приглашениями, RBAC, администраторами платформы, доверенными издателями/ключами, `.xpkg`, установками, планами и runtime. Пароли, deployment secrets и исполнение пакетов в браузер не переносятся. В 6B добавлены Gateway identity metadata, backup/restore и скомпилированный раздел «Деловые записи». Для новых storage API требуется Core Sprint 6B.

Начните с [локальной разработки и настоящих E2E](docs/platform-console-development.md), [настройки OIDC](docs/platform-console-authentication.md) и [проверенного API contract](docs/platform-console-api-contract.md). Другие документы: [архитектура](docs/platform-console-architecture.md), [UI](docs/platform-console-ui.md), [Module Manager](docs/platform-console-module-manager.md), [deployment](docs/platform-console-deployment.md), [безопасность и dependency exception](docs/platform-console-security.md), [результаты Sprint 5](docs/sprint-5-validation.md).

```bash
npm ci
npm run console:typecheck
npm run console:lint
npm run console:test
npm run console:build
npm run console:bundle-check
```

Основные команды относятся к единому `xarionix-web`. Для старой ERP используйте
`npm run erp:legacy:start` / `npm run erp:legacy:build`; все прежние tests сохранены.

This project was generated using [Angular CLI](https://github.com/angular/angular-cli) version 21.2.6.

## Development server

To start a local development server, run:

```bash
ng serve xarionix-web
```

Once the server is running, open your browser and navigate to `http://localhost:4200/`. The application will automatically reload whenever you modify any of the source files.

В едином Web `/core-api` направлен в Core, `/api/v1` — в OIDC-совместимый ERP
(`XARIONIX_WEB_ERP_TARGET`, по умолчанию localhost:8001). Включите `erpEnabled`
после настройки [bindings и audience](../xarionix-erp/docs/platform-oidc.md).
Legacy proxy `/api` → localhost:3000 и `/map` → localhost:8088 сохранён отдельно.

## Address map deployment

MapLibre and its copied stylesheet are loaded only after the user opens the map.
The Angular bundle contains neither the Yandex Tiles API key nor the tile-signing
secret. In production, route paths without changing their public origin:

```text
/api/v1/*     -> FastAPI
/map/tiles/*  -> xarionix_map_proxy:8080
```

Do not expose the proxy's internal origin listener or rewrite the relative tile
URL to a Docker hostname in frontend configuration. The Yandex logo stored in
`public/yandex-logo-ru.svg` is the unmodified Russian asset from the official
Tiles API logo pack.

## Code scaffolding

Angular CLI includes powerful code scaffolding tools. To generate a new component, run:

```bash
ng generate component component-name
```

For a complete list of available schematics (such as `components`, `directives`, or `pipes`), run:

```bash
ng generate --help
```

## Building

To build the project run:

```bash
ng build xarionix-web
```

This will compile your project and store the build artifacts in the `dist/` directory. By default, the production build optimizes your application for performance and speed.

## Running unit tests

To execute unit tests with the [Vitest](https://vitest.dev/) test runner, use the following command:

```bash
ng test xarionix-web
```

## GitLab CI

The `.gitlab-ci.yml` pipeline installs the locked dependencies with `npm ci`,
runs the unit tests once in CI mode, and creates a production build. The
generated `dist/` directory is published as a pipeline artifact for one week.

The pipeline requires a GitLab Runner with a Docker or Kubernetes executor and
access to the `node:22-alpine` image.

## Running end-to-end tests

For end-to-end (e2e) testing, run:

```bash
ng e2e
```

Angular CLI does not come with an end-to-end testing framework by default. You can choose one that suits your needs.

### Map workspace regression checks

The project already includes a Playwright + real MapLibre/WebGL verification
runner. See [the map workspace guide](docs/map-workspace.md) for layers,
passports, saved filters, expanded mode and reproducible local-fixture checks.
These checks do not send requests to Yandex or mutate the development API.

## Additional Resources

For more information on using the Angular CLI, including detailed command references, visit the [Angular CLI Overview and Command Reference](https://angular.dev/tools/cli) page.

Для совместной установки с Core и optional ERP используйте соседний workspace `xarionix-deploy`: `./xarionix init && ./xarionix up`. `deploy/web/Dockerfile` собирает один production Angular entry point; публичный `console-config.json` генерируется отдельно и не содержит credentials. Самостоятельные `npm start`, production/legacy builds и существующие тесты сохраняются.
