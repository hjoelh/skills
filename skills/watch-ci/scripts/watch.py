"""Return a PR snapshot immediately, or wait quietly for a meaningful change."""

import argparse
import hashlib
import json
import subprocess
import sys
import time


def gh(*args, checks=False):
    result = subprocess.run(["gh", *args], capture_output=True, text=True, timeout=60)
    if checks and result.returncode == 1 and result.stderr.startswith("no checks reported"):
        return "[]"
    if result.returncode and not (checks and result.stdout.lstrip().startswith("[")
                                  and result.returncode in (1, 8)):
        raise RuntimeError(result.stderr.strip() or f"gh exited with {result.returncode}")
    return result.stdout


def digest(value):
    content = json.dumps(value, sort_keys=True).encode()
    return hashlib.sha256(content).hexdigest()


def read_snapshot(repo, number):
    pr = json.loads(gh("pr", "view", number, "-R", repo, "--json", "headRefOid,state"))
    rows = json.loads(gh("pr", "checks", number, "-R", repo, "--json",
                         "bucket,name,workflow,link", checks=True))
    pending = [row["name"] for row in rows if row["bucket"] == "pending"]
    failed = sorted((row for row in rows if row["bucket"] in ("fail", "cancel")),
                    key=lambda row: (row["link"], row["workflow"], row["name"]))
    if pending:
        phase = "pending"
    elif rows:
        phase = "settled"
    else:
        phase = "absent"
    passed = sum(row["bucket"] == "pass" for row in rows)
    skipped = sum(row["bucket"] == "skipping" for row in rows)

    # Review bodies can be edited. Inline replies are pull comments in the REST API.
    feedback = {}
    endpoints = {
        "conversation": (f"issues/{number}/comments", "[.id,.updated_at]"),
        "inline": (f"pulls/{number}/comments", "[.id,.updated_at]"),
        "reviews": (f"pulls/{number}/reviews", "[.id,.state,.body]"),
    }
    for source, (path, fields) in endpoints.items():
        records = gh("api", "--paginate", f"repos/{repo}/{path}?per_page=100",
                     "--jq", f".[] | {fields} | @json")
        feedback[source] = digest(records)

    token = digest([repo, number, pr, phase, failed, feedback,
                    (passed, skipped) if phase == "settled" else None])
    return {"token": token, "head": pr["headRefOid"], "pr_state": pr["state"],
            "checks": phase, "passed": passed, "skipped": skipped, "pending": pending, "failed": failed}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repo", metavar="OWNER/REPO")
    parser.add_argument("number", type=int)
    parser.add_argument("--since", help="token from the last processed snapshot")
    parser.add_argument("--interval", type=int, default=30)
    parser.add_argument("--timeout", type=int, default=600)
    args = parser.parse_args()
    if min(args.number, args.interval, args.timeout) < 1:
        parser.error("PR number, interval and timeout must be positive")

    deadline = time.monotonic() + args.timeout
    while True:
        snapshot = read_snapshot(args.repo, str(args.number))
        if args.since != snapshot["token"]:
            reason = "changed" if args.since else "snapshot"
        elif time.monotonic() >= deadline:
            reason = "timeout"
        else:
            time.sleep(min(args.interval, max(0, deadline - time.monotonic())))
            continue
        print(json.dumps({"reason": reason, **snapshot}))
        return


if __name__ == "__main__":
    try:
        main()
    except (OSError, RuntimeError, subprocess.TimeoutExpired, ValueError) as error:
        sys.exit(f"watch-ci: {error}")
