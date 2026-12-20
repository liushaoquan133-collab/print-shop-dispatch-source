"""Run legacy dispatch regression checks in independent temporary source copies."""
from pathlib import Path
import shutil
import subprocess
import tempfile

root = Path(__file__).resolve().parent.parent
files = ['order', 'rider', 'admin-cancel', 'admin-cancel-api', 'admin-permissions', 'batch-order', 'daily-earn', 'deadline', 'deadline-ui', 'finance', 'finance-ui', 'rider-refresh', 'withdrawal-workflow', 'rider-duty', 'rider-duty-api']
failed = []
for name in files:
    with tempfile.TemporaryDirectory(prefix='dispatch-regression-') as directory:
        stage = Path(directory).resolve()
        assert stage.is_relative_to(Path(tempfile.gettempdir()).resolve())
        for subdir in ['server', 'admin', 'miniapp']:
            shutil.copytree(root / 'dispatch' / subdir, stage / 'dispatch' / subdir, ignore=shutil.ignore_patterns('__pycache__'))
        result = subprocess.run(['node', str(stage / 'dispatch/server/test' / (name + '.test.js'))], cwd=stage, capture_output=True, text=True, encoding='utf-8', errors='replace', timeout=90)
        print(('PASS ' if result.returncode == 0 else 'FAIL ') + name, flush=True)
        if result.returncode:
            failed.append(name)
            print((result.stdout + result.stderr)[-6000:], flush=True)
if failed:
    raise SystemExit('Failed: ' + ', '.join(failed))
print(str(len(files)) + ' isolated legacy test files passed')
