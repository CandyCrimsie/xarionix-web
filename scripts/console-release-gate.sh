#!/bin/sh
# Run only from reviewed checkouts on the trusted disposable acceptance host.
set -eu
umask 077
cd "$(dirname "$0")/.."
web=$(pwd -P)
core=$(cd "${XARIONIX_CORE_CHECKOUT:-../xarionix-core}" && pwd -P)
erp=$(cd "${XARIONIX_ERP_CHECKOUT:-../xarionix-erp}" && pwd -P)
: "${XARIONIX_RELEASE_WEB_REF:?Specify the reviewed Web commit}"
: "${XARIONIX_RELEASE_CORE_REF:?Specify the reviewed Core commit}"
: "${XARIONIX_RELEASE_ERP_REF:?Specify the reviewed ERP commit}"
: "${XARIONIX_RUNTIME_ENGINE_SOCKET:?Specify an empty dedicated native rootless engine}"

check_ref() {
    repository=$1
    expected=$2
    test "$(git -C "$repository" rev-parse HEAD)" = "$expected"
    test -z "$(git -C "$repository" status --porcelain --untracked-files=normal)"
}
check_ref "$web" "$XARIONIX_RELEASE_WEB_REF"
check_ref "$core" "$XARIONIX_RELEASE_CORE_REF"
check_ref "$erp" "$XARIONIX_RELEASE_ERP_REF"
mkdir -p reports
# Remove only this gate's previous output so a failed run cannot reuse old proof.
rm -f reports/console-release-refs.txt reports/console-module-ui-e2e.xml
printf 'web=%s\ncore=%s\nerp=%s\n' \
    "$XARIONIX_RELEASE_WEB_REF" "$XARIONIX_RELEASE_CORE_REF" "$XARIONIX_RELEASE_ERP_REF" \
    > reports/console-release-refs.txt
npm ci
npm run build
"$core/.venv/bin/python" scripts/console_integration.py --core "$core" --erp "$erp"
"$core/.venv/bin/python" -u scripts/console_integration.py --core "$core" --module-ui \
    --runtime-socket "$XARIONIX_RUNTIME_ENGINE_SOCKET"
test -s reports/console-module-ui-e2e.xml
check_ref "$web" "$XARIONIX_RELEASE_WEB_REF"
check_ref "$core" "$XARIONIX_RELEASE_CORE_REF"
check_ref "$erp" "$XARIONIX_RELEASE_ERP_REF"
