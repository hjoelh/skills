import { parseArgs } from "node:util";

type Check = {
  bucket: string;
  name: string;
  workflow: string;
  link: string;
};

async function gh(args: string[]): Promise<string> {
  const proc = Bun.spawn(["gh", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: 60_000,
  });
  const [stdout, stderr, status] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);

  if (status === 0) return stdout;
  if (args[0] === "pr" && args[1] === "checks") {
    if (status === 1 && stderr.startsWith("no checks reported")) return "[]";
    if ((status === 1 || status === 8) && stdout.trimStart().startsWith("[")) return stdout;
  }
  throw new Error(stderr.trim() || `gh exited with ${status}`);
}

function digest(value: unknown): string {
  return new Bun.CryptoHasher("sha256").update(JSON.stringify(value)).digest("hex");
}

async function readSnapshot(repo: string, number: string) {
  const target = [number, "-R", repo];
  const pr: { headRefOid: string; state: string } = JSON.parse(
    await gh(["pr", "view", ...target, "--json", "headRefOid,state"]),
  );
  const rows: Check[] = JSON.parse(
    await gh(["pr", "checks", ...target, "--json", "bucket,name,workflow,link"]),
  );
  const pending = rows.filter(row => row.bucket === "pending").map(row => row.name);
  const failed = rows.filter(row => row.bucket === "fail" || row.bucket === "cancel");
  failed.sort((a, b) => a.link.localeCompare(b.link)
    || a.workflow.localeCompare(b.workflow) || a.name.localeCompare(b.name));
  const passed = rows.filter(row => row.bucket === "pass").length;
  const skipped = rows.filter(row => row.bucket === "skipping").length;
  const checks = pending.length ? "pending" : rows.length ? "settled" : "absent";

  // Inline replies are pull comments. Review bodies can change after submission.
  const feedback = [];
  for (const [path, fields] of [
    [`issues/${number}/comments`, "[.id,.updated_at]"],
    [`pulls/${number}/comments`, "[.id,.updated_at]"],
    [`pulls/${number}/reviews`, "[.id,.state,.body]"],
  ]) {
    const records = await gh(["api", "--paginate", `repos/${repo}/${path}?per_page=100`,
      "--jq", `.[] | ${fields} | @json`]);
    feedback.push(digest(records));
  }

  const token = digest([repo, number, pr.headRefOid, pr.state, checks, failed,
    feedback, checks === "settled" ? [passed, skipped] : null]);
  return { token, head: pr.headRefOid, pr_state: pr.state, checks, passed, skipped, pending, failed };
}

function positiveInteger(value: string, name: string): number {
  const number = Number(value);
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(number) || number < 1) {
    throw new Error(`${name} must be a positive integer`);
  }
  return number;
}

async function main() {
  const { positionals, values } = parseArgs({
    args: Bun.argv.slice(2),
    allowPositionals: true,
    options: {
      since: { type: "string" },
      interval: { type: "string", default: "30" },
      timeout: { type: "string", default: "600" },
      help: { type: "boolean", short: "h" },
    },
  });
  const usage = "bun scripts/watch.ts OWNER/REPO NUMBER [--since TOKEN] [--interval SECONDS] [--timeout SECONDS]";
  if (values.help) return console.log(usage);
  if (positionals.length !== 2) throw new Error(usage);
  const [repo, rawNumber] = positionals;
  const number = String(positiveInteger(rawNumber, "PR number"));
  const interval = positiveInteger(values.interval, "interval") * 1000;
  const deadline = performance.now() + positiveInteger(values.timeout, "timeout") * 1000;

  while (true) {
    const snapshot = await readSnapshot(repo, number);
    const remaining = deadline - performance.now();
    if (values.since === snapshot.token && remaining > 0) {
      await Bun.sleep(Math.min(interval, remaining));
      continue;
    }
    const reason = values.since === undefined ? "snapshot" : values.since === snapshot.token ? "timeout" : "changed";
    console.log(JSON.stringify({ reason, ...snapshot }));
    return;
  }
}

main().catch(error => {
  console.error(`watch-ci: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
