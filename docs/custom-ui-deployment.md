# Развёртывание

По умолчанию исполняемые модули выключены. В существующем xarionix-deploy задайте в конфигурации init XARIONIX_CUSTOM_ASSET_ORIGIN и XARIONIX_CUSTOM_MODULES. Нужен встроенный Core. Пример для локального стенда с Web на http://localhost:4200

```dotenv
XARIONIX_CUSTOM_ASSET_ORIGIN=http://localhost:9040
XARIONIX_CUSTOM_MODULES=demo-business-lab
```

В HTTPS-окружении нужен отдельный hostname на порту Web, например https://assets.example.test. Сертификат Web должен включать и этот hostname. Предпочтителен отдельный регистрируемый домен. Запрещены общие cookies. Генератор выпускает Nginx server, frame-src, customAssetOrigin и настройки Core. Не редактируйте сгенерированные файлы. Убедитесь через doctor, что API недоступен на asset origin. Проверяйте доступность после смены конфигурации.

При ручной установке передайте Core XARIONIX_CUSTOM_WEB_ORIGIN, XARIONIX_CUSTOM_ASSET_ORIGIN и XARIONIX_CUSTOM_MODULES в виде JSON-массива ID. В console-config.json задайте тот же customAssetOrigin, а в frame-src хоста добавьте точный сайт. Проксируйте только /assets/ с Host сайта, без Cookie, Authorization, логов URL, query, редиректов и Set-Cookie. Единственный worker Core должен обслуживать оба входа. Ограничения описаны в Core docs/module-custom-ui-assets.md. Основной домен не должен выдавать код издателя.
