import { expect, test } from "bun:test";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

const watcher = new URL("../skills/watch-ci/scripts/watch.ts", import.meta.url).pathname;

test("delivers inline feedback with an empty review body, then waits for changes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "watch-ci-feedback-"));
  const gh = join(dir, "gh");
  // Emit the same projected records as gh api --paginate --jq. Advance the
  // fixture between polls so a new reply arrives while the watcher is asleep.
  const fake = `#!/bin/sh
set -eu
case "$1 $2" in
  "pr view") echo '{"headRefOid":"abc","state":"OPEN"}' ;;
  "pr checks") echo '[]' ;;
  "api --paginate")
    case "$3" in
      */issues/1/comments*) cat conversation ;;
      */pulls/1/comments*) cat inline ;;
      */pulls/1/reviews*) cat reviews; if [ -f next-inline ]; then mv next-inline inline; fi ;;
      *) exit 2 ;;
    esac ;;
  *) exit 2 ;;
esac`;
  const run = async (...args: string[]) => {
    const proc = Bun.spawn([process.execPath, watcher, "org/repo", "1", ...args], {
      cwd: dir, env: { ...process.env, PATH: dir + delimiter + process.env.PATH },
      stdout: "pipe", stderr: "pipe",
    });
    const [out, err, status] = await Promise.all([
      new Response(proc.stdout).text(), new Response(proc.stderr).text(), proc.exited,
    ]);
    if (status !== 0) throw new Error(err);
    return JSON.parse(out);
  };

  try {
    await writeFile(gh, fake);
    await chmod(gh, 0o755);
    const finding = { id: 1, body: "Closed invitations are reused.", author: "bot", path: "invite.ts", line: 42, url: "inline/1" };
    const reply = { ...finding, id: 2, body: "Please check this case.", in_reply_to_id: 1, url: "inline/2" };
    await writeFile(join(dir, "conversation"), "");
    await writeFile(join(dir, "inline"), JSON.stringify(finding) + "\n");
    await writeFile(join(dir, "reviews"), JSON.stringify({ id: 1, state: "COMMENTED", body: "" }));

    const initial = await run();
    expect(initial.feedback.mode).toBe("all");
    expect(initial.feedback.items).toContainEqual(expect.objectContaining({
      source: "inline", id: 1, preview: finding.body, url: finding.url,
    }));

    await writeFile(join(dir, "next-inline"), [finding, reply].map(x => JSON.stringify(x)).join("\n"));
    const changed = await run("--since", initial.token, "--interval", "1");
    expect(changed.feedback.mode).toBe("delta");
    expect(changed.feedback.items).toMatchObject([{ source: "inline", id: 2, in_reply_to_id: 1, preview: reply.body }]);

    const idle = await run("--since", changed.token, "--timeout", "1");
    expect(idle.reason).toBe("timeout");
    expect(idle.feedback).toEqual({ mode: "unchanged", items: [] });

    await writeFile(join(dir, "conversation"), JSON.stringify({ id: 3, url: "issue/3", body: "x".repeat(501) }));
    const catchup = await run("--since", changed.token);
    expect(catchup.feedback.mode).toBe("all");
    expect(catchup.feedback.items).toContainEqual(expect.objectContaining({
      source: "conversation", id: 3, preview: "x".repeat(500), truncated: true,
    }));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}, 15000);
