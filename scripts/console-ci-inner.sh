#!/bin/sh
set -eu
umask 077
mkdir -p "$TMPDIR"
ln -s /opt/console/node_modules node_modules
python -m pip install --no-deps --editable ../core >/dev/null
python -m venv ../erp/.venv
../erp/.venv/bin/python -m pip install --no-cache-dir -r ../erp/requirements.txt >/dev/null
python scripts/test_console_ci.py
python scripts/validate_web_nginx.py
npm run build
npm run console:build
npm run console:bundle-check
# Compile the real publisher example in addition to the Chromium policy probe.
node scripts/build-custom.mjs "$TMPDIR/hello-custom-ui"
node scripts/custom-ui-isolation.mjs
node scripts/custom-bridge-browser.mjs
python scripts/console_contract.py --core ../core --check
python scripts/console_integration.py --core ../core --erp ../erp
