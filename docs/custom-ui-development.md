# Сборка журнала компании

В соседних каталогах требуются Core с установленным dev-окружением, Docker с BuildKit и Web с Node из проекта. В отдельном терминале без записи истории секретов выполните из Web на одноразовом стенде.

```sh
set -eu
umask 077
WORK=$(mktemp -d)
npm ci
npm run build
node scripts/build-custom.mjs "$WORK/frontend"
cd ../xarionix-core
.venv/bin/python -m scripts.xpkg keygen --private-key "$WORK/signing.key" --public-key "$WORK/public.txt"
.venv/bin/python -m scripts.module_ui_demo --demo business --suffix lab --publisher ui-lab \
  --version 1.1.0 --platform linux/amd64 --signing-key "$WORK/signing.key" \
  --key-id lab-key --frontend "$WORK/frontend" --output "$WORK/release"
```

Храните закрытый ключ вне Web, CAS и репозиториев. Для ARM используйте linux/arm64. Администратор с MFA регистрирует издателя ui-lab, ключ lab-key из public.txt и пространство demo_business_lab. Загрузите release/runtime.xpkg в каталоге пакетов. Сверьте права, издателя, SHA и список операций. Отдельно отметьте согласие на исполнение JavaScript при утверждении install и enable. Доверенный исполнитель применяет проверенные планы. Для module-api-postgres-v1 нужны зарегистрированный агент, изолированный rootless Docker, PostgreSQL sidecar и подключённый Gateway. Выполните provision и start, после enable запустите соответствующее поколение. Участнику компании выдайте demo_business_lab.items.read и для записи demo_business_lab.items.create.

Откройте /modules/demo-business-lab/pages/journal в выбранной компании. Журнал использует тот же backend, что декларативная таблица. Версия 1.1.1 оставляет в журнале только чтение. В примере AOT исполняется с отдельным чанком сортировки, CSS, PNG и локальным шрифтом Golos с лицензией OFL в CSS. Схемы и операции генерирует Python SDK, inventory и подпись создаёт существующий xpkg.

Для полной автоматизированной установки в одноразовом окружении после сборки Web

```sh
../xarionix-core/.venv/bin/python -u scripts/console_integration.py --core ../xarionix-core --module-ui --runtime-socket "$RUNTIME_SOCKET"
```

RUNTIME_SOCKET должен быть локальным путём к выделенному rootless Docker Linux c cgroup v2 и делегированными лимитами. Docker Desktop подходит только для управляющего стека. Скрипт создаёт временные ключи и случайный ID после вычисления SHA Web. Не передавайте ему рабочий Docker socket.

## Контроль в CI

В console:integration используется подготовленный с нуля Docker executor. Скрипт scripts/console-ci-inner.sh компилирует пример через Angular compiler, Babel linker и esbuild. Прямые версии @babel/core и esbuild зафиксированы в package.json и package-lock.json. Два запуска Chromium проверяют изоляцию и обмен через реальный код хоста. E2E с бизнес-данными запускается отдельно на выделенном движке. В журнале Docker usage at browser readiness показывает размеры классов данных Docker на момент готовности браузера. Общие слои образов и кеш могут пересекаться.

Сборка примера не изменяет каталог dist/xarionix-web. Для проверки архива без установки создайте **только на тестовом стенде** отдельный список доверия с открытым ключом, созданным командой keygen выше. Команды выполняются из Core в том же терминале.

```sh
.venv/bin/python - "$WORK" <<'PYTHON'
import json
import sys
from pathlib import Path
root = Path(sys.argv[1])
key = dict(publisher_id="ui-lab", key_id="lab-key",
           public_key=(root / "public.txt").read_text().strip(),
           namespaces=["demo_business_lab"])
(root / "test-trust.json").write_text(json.dumps(dict(schema_version=1, keys=[key])))
PYTHON
.venv/bin/python -m scripts.xpkg verify --package "$WORK/release/runtime.xpkg" --trust-store "$WORK/test-trust.json"
```

Проверяйте ok, cryptographic_validity, current_trust и SHA. Автономный верификатор всегда оставляет deployment_ready и execution_supported выключенными. Допуск к выполнению определяется отдельным планом в Core.
