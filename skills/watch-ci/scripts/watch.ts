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

type Feedback = {
  source: "conversation" | "inline" | "review";
  id: number;
  author: string | null;
  url: string;
  body: string;
  updated_at?: string;
  state?: string;
  path?: string;
  line?: number | null;
  in_reply_to_id?: number | null;
};

async function readFeedback(repo: string, number: string): Promise<Feedback[]> {
  // The flat pull-comments endpoint includes inline findings and their replies
  // regardless of the parent review body or the thread's resolution state.
  const sources = [
    { source: "conversation", path: `issues/${number}/comments`, fields: "updated_at" },
    { source: "inline", path: `pulls/${number}/comments`, fields: "updated_at,path,line,in_reply_to_id" },
    { source: "review", path: `pulls/${number}/reviews`, fields: "state" },
  ] as const;
  const items: Feedback[] = [];
  for (const { source, path, fields } of sources) {
    const records = await gh(["api", "--paginate", `repos/${repo}/${path}?per_page=100`,
      "--jq", `.[] | {id,author:.user.login,url:.html_url,body:(.body // ""),${fields}} | @json`]);
    for (const record of records.trim().split("\n")) {
      if (record) items.push({ ...JSON.parse(record), source });
    }
  }
  return items;
}

function feedbackKey(item: Feedback): string {
  return `${item.source}:${item.id}`;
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

  const feedback = await readFeedback(repo, number);
  const checkToken = digest([repo, number, pr.headRefOid, pr.state, checks, failed,
    checks === "settled" ? [passed, skipped] : null]);
  const token = `${checkToken}.${digest(feedback)}`;
  return { token, head: pr.headRefOid, pr_state: pr.state, checks, passed, skipped, pending, failed, feedback };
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

  let baseline: Map<string, string> | undefined;
  while (true) {
    const { feedback, ...snapshot } = await readSnapshot(repo, number);
    const remaining = deadline - performance.now();
    if (values.since === snapshot.token && remaining > 0) {
      baseline ??= new Map(feedback.map(item => [feedbackKey(item), digest(item)]));
      await Bun.sleep(Math.min(interval, remaining));
      continue;
    }
    const reason = values.since === undefined ? "snapshot" : values.since === snapshot.token ? "timeout" : "changed";
    const feedbackChanged = values.since?.split(".")[1] !== snapshot.token.split(".")[1];
    // After a restart a changed digest alone cannot identify individual edits.
    // Reconcile all current items rather than skipping feedback from that gap.
    let mode = "unchanged";
    let items: Feedback[] = [];
    if (feedbackChanged) {
      mode = baseline ? "delta" : "all";
      items = feedback.filter(item => baseline?.get(feedbackKey(item)) !== digest(item));
    }
    const previews = items.map(({ body, ...item }) => ({
      ...item, preview: body.slice(0, 500), truncated: body.length > 500,
    }));
    console.log(JSON.stringify({ reason, ...snapshot, feedback: { mode, items: previews } }));
    return;
  }
}

main().catch(error => {
  console.error(`watch-ci: ${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
});
