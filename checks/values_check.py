"""Check that the app computes the published values, bit for bit: every method and correction, on inputs
whose results the published reference has computed.

  python checks/values_check.py --bench BENCH [--app target/app/snowmappy-app.exe]

BENCH is a copy of the engine's bench/ folder: its judge (compare_outputs.py) and, in golden/, the results
its make_fixtures.py wrote with the reference; .github/workflows/ci.yml shows how. Their inputs are in
checks/fixtures/ (results without inputs there are left out). Each run goes through the app's own worker program, as a run started in its window does.
Exit 0 only if every value of every run is the reference's.
"""
import argparse
import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

here = Path(__file__).resolve().parent
ap = argparse.ArgumentParser()
ap.add_argument("--bench", type=Path, required=True)
ap.add_argument("--app", type=Path, default=here.parent / "target/app/snowmappy-app.exe")
a = ap.parse_args()
app = a.app.resolve()
SPATIAL = {"old": "elevation_mean", "new": "neighbor_based", "none": "none"}


def ask(jobs: Path, *words: str) -> dict:
    done = subprocess.run([app, *words, "--jobs", jobs], capture_output=True, text=True, encoding="utf-8")
    if done.returncode:
        sys.exit(f"snowmappy-app {' '.join(words)}: {done.stderr or done.stdout}")
    return json.loads(done.stdout)


failed = total = 0
with tempfile.TemporaryDirectory(ignore_cleanup_errors=True) as tmp:
    for golden in sorted(p for p in (a.bench / "golden").glob("*/*_*") if p.is_dir() and (here / "fixtures" / p.parent.name).is_dir()):
        method, spatial = golden.name.rsplit("_", 1)
        out, jobs = Path(tmp) / golden.parent.name / golden.name, Path(tmp) / "jobs"
        run = ask(jobs, "start", "--from-cached", str(here / "fixtures" / golden.parent.name), "--out", str(out), "--name", "out",
                  "--method", method, "--spatial", SPATIAL[spatial])["id"]
        while (state := ask(jobs, "status", run))["state"] in ("queued", "computing"):
            time.sleep(0.2)
        judge = subprocess.run([sys.executable, a.bench / "compare_outputs.py", golden, out], capture_output=True, text=True, encoding="utf-8")
        ok = state["state"] == "done" and judge.returncode == 0
        failed, total = failed + (not ok), total + 1
        print(f"{golden.parent.name} {golden.name}: {'PASS' if ok else 'FAIL ' + state['state'] + ' ' + judge.stdout[-600:]}")
print(f"{total - failed} of {total} runs give the published values")
sys.exit(1 if failed or not total else 0)
