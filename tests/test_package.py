"""Regression tests for tools/package.sh. Run with python3 tests/test_package.py."""

import json
import runpy
import subprocess
import tempfile
import unittest
from pathlib import Path
from zipfile import ZipFile


ROOT = Path(__file__).resolve().parents[1]


class PackageTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.project = Path(temp.name) / "test project"
        tools = self.project / "tools"
        tools.mkdir(parents=True)
        for name in ("package.sh", "package_extension.py"):
            (tools / name).write_bytes((ROOT / "tools" / name).read_bytes())
        self.source = self.project / "extension"
        self.files = {}
        for path in (ROOT / "extension").rglob("*"):
            name = path.relative_to(ROOT / "extension")
            if any(p.startswith(".") for p in name.parts) or not path.is_file():
                continue
            self.files[name.as_posix()] = path.read_bytes()
        manifest = json.loads(self.files["manifest.json"])
        manifest["version"] = "3.2.1"
        self.files["manifest.json"] = json.dumps(manifest).encode()
        self.files["lib/local.js"] = b"export const local = true;"
        for name, content in self.files.items():
            target = self.source / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(content)
        (self.source / "lib/.DS_Store").write_bytes(b"ignored")
        self.output = self.project / "dist/flowread-3.2.1.zip"

    def package(self):
        return subprocess.run(
            ["sh", str(self.project / "tools/package.sh")],
            cwd=self.project.parent, capture_output=True, text=True,
        )

    def test_current_files_and_reproducibility(self):
        result = self.package()
        self.assertEqual(result.returncode, 0, result.stderr)
        with ZipFile(self.output) as archive:
            self.assertNotIn("key", json.loads(archive.read("manifest.json")))
            self.assertCountEqual(archive.namelist(), self.files)
            for name, content in self.files.items():
                self.assertEqual(archive.read(name), content, name)
        original = self.output.read_bytes()
        result = self.package()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(self.output.read_bytes(), original)

    def test_privacy_page_matches_policy(self):
        render = runpy.run_path(str(ROOT / "tools/build_privacy.py"))["render"]
        self.assertEqual(render(), self.files["privacy.html"].decode())

    def test_bad_input_preserves_existing_archive(self):
        self.output.parent.mkdir()
        self.output.write_bytes(b"previous archive")
        json_pack_path = "glosspacks/" + json.loads(self.files["glosspacks/index.json"])["packs"]["ja"]["file"]
        for name, data in [
            ("content.css", b"%TSD-Header-###%\x00"),
            ("background.js", b"function ("),
            ("manifest.json", b"{"),
            ("manifest.json", json.dumps(dict(json.loads(self.files["manifest.json"]), key="")).encode()),
            ("popup.html", None),
            ("privacy.html", None),
            ("glosspacks/LICENSE.md", None),
            (json_pack_path, b"truncated"),
        ]:
            with self.subTest(name=name):
                path = self.source / name
                if data is None:
                    path.unlink()
                else:
                    path.write_bytes(data)
                result = self.package()
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(name, result.stderr)
                self.assertEqual(self.output.read_bytes(), b"previous archive")
                path.write_bytes(self.files[name])


if __name__ == "__main__":
    unittest.main()
