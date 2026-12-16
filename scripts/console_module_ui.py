"""Private, disposable native fixtures for the real browser → Core → Gateway test."""

import hashlib
import json
import os
import subprocess
import sys
import uuid


def build_id(root):
    digest = hashlib.sha256()
    for path in sorted(root.rglob("*")):
        if path.is_file():
            digest.update(path.relative_to(root).as_posix().encode() + b"\0")
            digest.update(hashlib.sha256(path.read_bytes()).digest())
    if not (root / "index.html").is_file():
        raise RuntimeError("Build unified Web before starting the browser test")
    return digest.hexdigest()


class ModuleUIFixture:
    def __init__(self, core, folder, socket, engine_id, host_id, run):
        from scripts.deployment_agent.engine import Engine

        self.core, self.folder, self.host_id = core, folder, host_id
        self.engine = Engine(socket, engine_id)
        self.run = run
        self.docker = ["docker", "--host", "unix://" + str(socket)]
        self.sidecar = "xarionix-module-postgres:ui-" + host_id
        self.previous_images = {img["Id"] for img in self.engine.call("GET", "/images/json")}
        self.images = set()
        self.gateway = None
        self.postgres_image = None

    def prepare(self, platform, root, suffix):
        from stateful_helpers import stateful_package

        self.root, self.hash = root, build_id(root)
        frontend=self.folder / "journal"
        self.run(["node","scripts/build-custom.mjs",str(frontend)])
        publisher = "browser-" + suffix
        print("Signed demo build after Web SHA-256 " + self.hash, flush=True)
        self.run([*self.docker, "build", "--tag", self.sidecar, str(self.core / "deploy/module-postgresql")])
        self.postgres_image = self.run(
            [*self.docker, "image", "inspect", "--format", "{{.Id}}", self.sidecar]
        ).decode().strip()
        packages, key = {}, None
        for demo, version in (("business", "1.1.0"), ("infrastructure", "1.1.0"),
                              ("api-only", "1.1.0"), ("business", "1.1.1")):
            name = demo if version == "1.1.0" else "upgrade"
            bundle = stateful_package(
                self.folder / name, platform=platform, publisher=publisher, backend="postgresql",
                demo=demo, suffix=suffix, version=version, key=key, frontend=frontend if demo=="business" else None,
            )
            key = key or bundle["path"].parent / "private.key"
            module_id = bundle["manifest"]["module"]["id"]
            if any(module_id.encode() in p.read_bytes() or suffix.encode() in p.read_bytes()
                   for p in root.rglob("*.js")):
                raise RuntimeError("Demo identity must be unknown to the compiled Web")
            self.images.add(bundle["contract"]["config_digest"])
            packages[name] = {
                "path": str(bundle["path"]), "id": module_id, "namespace": bundle["namespace"],
                "sha": bundle["report"]["package_sha256"],
                "permissions": [p["key"] for p in bundle["manifest"]["permissions"]["definitions"]],
            }
        return {"suffix": suffix, "publisher": publisher, "packages": packages,
                "publicKey": bundle["trust"].keys[0].public_key, "hash": self.hash}

    def start_gateway(self, config, secret):
        if self.gateway is not None:
            raise RuntimeError("Gateway already started")
        env = {key: os.environ[key] for key in ("PATH", "LANG") if key in os.environ}
        values = {
            "CORE_URL": config["PUBLIC_URL"], "ISSUER": config["OIDC_ISSUER"],
            "CLIENT_ID": "console-gateway", "CLIENT_SECRET": secret, "HOST_ID": self.host_id,
            "ENGINE_SOCKET": self.engine.socket, "ENGINE_ID": self.engine.expected_id,
            "STORAGE_ROOT": (self.folder / "agent").resolve(), "ISOLATED_HTTP": "true",
        }
        env.update({"XARIONIX_GATEWAY_" + key: str(value) for key, value in values.items()})
        self.gateway = subprocess.Popen(
            [sys.executable, "-m", "scripts.gateway_agent"], cwd=self.core, env=env,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )

    def stop_gateway(self):
        if self.gateway:
            self.gateway.terminate()
            try:
                self.gateway.wait(timeout=15)
            except subprocess.TimeoutExpired:
                self.gateway.kill()
                self.gateway.wait(timeout=5)
            self.gateway = None

    def verify_build(self):
        if self.hash != build_id(self.root):
            raise RuntimeError("Web build changed during native test")
        print("Unchanged Web SHA-256 " + self.hash, flush=True)

    def cleanup(self):
        # The host UUID is generated before the new installation. Only resources from this run.
        try:
            rows = self.engine.call("GET", "/volumes", params={
                "filters": json.dumps({"label": ["io.xarionix.deployment.host=" + self.host_id]})
            })
            for volume in rows.get("Volumes") or []:
                labels = volume.get("Labels") or {}
                if (labels.get("io.xarionix.deployment.host") == self.host_id
                        and labels.get("io.xarionix.postgres.engine") == self.engine.expected_id
                        and volume["Name"].startswith("xarionix-pg-" + uuid.UUID(self.host_id).hex + "-")):
                    self.engine.call("DELETE", "/volumes/" + volume["Name"])
            for digest in self.images:
                image = self.engine.call("GET", "/images/" + digest + "/json")
                if image and image["Id"] not in self.previous_images:
                    self.engine.call("DELETE", "/images/" + image["Id"], params={"noprune": "true"})
            if self.postgres_image:
                self.run([*self.docker, "image", "rm", self.sidecar])
        finally:
            self.engine.close()
