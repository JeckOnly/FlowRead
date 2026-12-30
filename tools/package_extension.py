"""Build and verify a Chrome Web Store ZIP from the current extension directory."""

import hashlib
import json
import re
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, BadZipFile, ZipFile, ZipInfo


def source_files(directory):
    for path in sorted(directory.iterdir()):
        if path.name.startswith("."):
            continue
        if path.is_symlink():
            raise ValueError(f"不支持符号链接: {path}")
        if path.is_dir():
            yield from source_files(path)
        elif path.is_file():
            yield path


def read_source(path):
    # 直接读取内容，避免系统 zip 将带有文件保护头的磁盘数据原样打包。
    data = path.read_bytes()
    if data.startswith(b"%TSD-Header-###%"):
        raise ValueError(f"{path} 含文件保护头，无法读取原始内容")
    if path.suffix in {".md", ".js", ".css", ".html", ".json", ".svg", ".tsv", ".txt"}:
        if b"\0" in data:
            raise ValueError(f"{path} 含异常二进制内容")
        data.decode("utf-8")
    if path.suffix == ".json":
        try:
            json.loads(data)
        except ValueError as error:
            raise ValueError(f"{path}: {error}") from error
    if path.suffix == ".js":
        result = subprocess.run(["node", "--input-type=module", "--check"], input=data)
        if result.returncode:
            raise ValueError(f"{path} JavaScript 语法检查失败")
    return data


def check_manifest(files):
    manifest = json.loads(files["manifest.json"])
    if "key" in manifest:
        raise ValueError("商店上传包的 manifest.json 不得包含 key 字段")
    version = manifest["version"]
    if not isinstance(version, str) or not re.fullmatch(r"[0-9]{1,5}(\.[0-9]{1,5}){0,3}", version):
        raise ValueError("manifest.json 版本号格式错误")
    parts = version.split(".")
    if not any(int(p) for p in parts) or any(int(p) > 65535 or str(int(p)) != p for p in parts):
        raise ValueError(f"manifest.json 版本号无效: {version}")
    if manifest["manifest_version"] != 3:
        raise ValueError("需要 Manifest V3")
    required = {
        manifest["background"]["service_worker"], manifest["options_page"],
        manifest["action"]["default_popup"], *manifest["icons"].values(),
        *manifest["action"]["default_icon"].values(),
        f'_locales/{manifest["default_locale"]}/messages.json',
    }
    for script in manifest["content_scripts"]:
        required.update(script.get("js", []), script.get("css", []))
    for group in manifest.get("web_accessible_resources", []):
        required.update(group["resources"])
    missing = required.difference(files)
    if missing:
        raise ValueError("缺少 manifest.json 引用的文件: " + ", ".join(sorted(missing)))
    return version


def check_offline_files(files):
    for path in ('privacy.html', 'glosspacks/LICENSE.md', 'glosspacks/index.json'):
        if not files.get(path):
            raise ValueError(f"缺少离线资源: {path}")
    packs = json.loads(files['glosspacks/index.json'])['packs']
    for lang in ('ja', 'ko'):
        meta = packs[lang]
        path = 'glosspacks/' + meta['file']
        data = files.get(path)
        if not data or len(data) != meta['size'] or hashlib.sha256(data).hexdigest() != meta['sha256']:
            raise ValueError(f"释义包缺失或校验失败: {path}")


def main():
    root = Path("extension")
    files = {p.relative_to(root).as_posix(): read_source(p) for p in source_files(root)}
    version = check_manifest(files)
    check_offline_files(files)
    output = Path("dist") / f"flowread-{version}.zip"
    output.parent.mkdir(exist_ok=True)
    # 在同一文件系统中生成并回读临时包，所有检查通过后才替换旧包。
    with TemporaryDirectory(dir=output.parent) as temp:
        archive = Path(temp) / output.name
        with ZipFile(archive, "w") as package:
            for name, data in files.items():
                # 固定时间和文件权限，避免仅因文件时间变化产生 ZIP 差异。
                info = ZipInfo(name)
                info.external_attr = 0o100644 << 16
                package.writestr(info, data, compress_type=ZIP_DEFLATED)
        with ZipFile(archive) as package:
            if package.namelist() != list(files):
                raise ValueError("ZIP 文件列表校验失败")
            for name, data in files.items():
                if package.read(name) != data:
                    raise ValueError(f"ZIP 文件内容校验失败: {name}")
        archive.replace(output)
    print(f"{output} ({len(files)} files, {output.stat().st_size} bytes)")


if __name__ == "__main__":
    try:
        main()
    except (OSError, BadZipFile, ValueError, KeyError) as error:
        sys.exit(f"打包失败: {error}")
