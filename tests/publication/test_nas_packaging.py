"""验证群晖套件健康状态判定与 NAS 打包配置。"""
import os
import stat
import subprocess
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
START_STOP_STATUS = ROOT / "packaging/synology/scripts/start-stop-status"
COMPOSE = ROOT / "packaging/synology/package/compose/compose.yaml"
CI = ROOT / "scripts/ci.sh"

FAKE_CURL = """#!/bin/sh
# 模拟 curl：仅带 -f 时对非 200 返回失败；正文按 FAKE_HEALTH 输出
fail=false
for arg in "$@"; do
    [ "$arg" = "-f" ] && fail=true
done
case "$FAKE_HEALTH" in
    200) printf '{"status":"ok","version":"e2e"}'; exit 0 ;;
    200-unavailable) printf '{"status":"unavailable"}'; exit 0 ;;
    404|500) if $fail; then exit 22; else printf '{"error":"unexpected"}'; exit 0; fi ;;
    *) exit 1 ;;
esac
"""


class SynologyHealthTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.bin = Path(self.temporary.name)
        curl = self.bin / "curl"
        curl.write_text(FAKE_CURL)
        curl.chmod(curl.stat().st_mode | stat.S_IXUSR)

    def tearDown(self):
        self.temporary.cleanup()

    def status_code(self, health):
        environment = {**os.environ, "FAKE_HEALTH": health, "PATH": f"{self.bin}:{os.environ['PATH']}"}
        return subprocess.run(["sh", str(START_STOP_STATUS), "status"], env=environment,
                              stdout=subprocess.PIPE, stderr=subprocess.STDOUT).returncode

    def test_healthy_service_reports_running(self):
        self.assertEqual(self.status_code("200"), 0)

    def test_http_errors_report_not_running(self):
        self.assertEqual(self.status_code("404"), 3)
        self.assertEqual(self.status_code("500"), 3)

    def test_200_without_ok_status_reports_not_running(self):
        self.assertEqual(self.status_code("200-unavailable"), 3)


class NasPackagingConfigTests(unittest.TestCase):
    def test_synology_compose_sets_platform_and_log_rotation(self):
        compose = COMPOSE.read_text()
        self.assertIn("WN_PLATFORM: synology", compose)
        self.assertIn("max-size: \"10m\"", compose)
        self.assertIn("max-file: \"3\"", compose)

    def test_ci_checks_all_nas_shell_scripts(self):
        ci = CI.read_text()
        for path in ["packaging/docker/docker-container.sh", "packaging/qnap/package_routines",
                     "packaging/qnap/shared/wrongnotebook.sh", "packaging/synology/scripts"]:
            self.assertIn(path, ci)


if __name__ == "__main__":
    unittest.main()
