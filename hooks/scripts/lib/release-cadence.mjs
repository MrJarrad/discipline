/* Release cadence (DISC-526, his card 14 Dec 2026: "Ship on clean review, tell me after"). The discipline plugin releases
   at most once a day, from the daily release train, with no go from him; a build thread never starts its own release.
   This is the check the commit gate runs on a release commit (one that bumps plugin.json's version): a bump inside
   WINDOW of the last version bump on the default branch is refused, unless the command names, in
   DISCIPLINE_RELEASE_NOW=<message id>, a message he wrote in this thread asking for it (a release he asked for now). */
import { spawnSync } from "node:child_process";

export const WINDOW_H = 20;
const NOW_ID = /\bDISCIPLINE_RELEASE_NOW=(cmsg_[A-Za-z0-9]+)/;

/** Seconds since epoch of the last commit on <ref> that changed plugin.json's version line, or null. */
export function lastReleaseAt(repo, ref = "origin/main") {
  const r = spawnSync("git", ["-C", repo, "log", ref, "-1", "--format=%ct", "-G", '"version":', "--", ".claude-plugin/plugin.json"], { encoding: "utf8" });
  const t = Number(r.stdout?.trim());
  return r.status === 0 && t > 0 ? t : null;
}

/** The text of each user entry of a transcript (JSONL), where wakes carry his messages. */
const userTexts = (jsonl) => String(jsonl || "").split("\n").flatMap((line) => {
  let e; try { e = JSON.parse(line); } catch { return []; }
  const c = e?.type === "user" ? e.message?.content : null;
  return typeof c === "string" ? [c] : Array.isArray(c) ? c.filter((b) => b?.type === "text").map((b) => b.text) : [];
});

/** True when the transcript holds a message he wrote (from="human") with this id. */
export const heWrote = (jsonl, id) =>
  userTexts(jsonl).some((t) => (t.match(/<message\b[^>]*>/g) || []).some((m) => /\sfrom="human"/.test(m) && m.includes(` id="${id}"`)));

/** null when the release may go ahead, else the refusal reason. nowS and lastS are seconds since epoch. */
export function cadenceProblem({ command, lastS, nowS, transcript }) {
  if (!lastS) return null;
  const hours = (nowS - lastS) / 3600;
  if (hours >= WINDOW_H) return null;
  const id = String(command || "").match(NOW_ID)?.[1];
  if (id && heWrote(transcript, id)) return null;
  const when = `${hours.toFixed(1)} hours ago`;
  return `Release-cadence gate: the last plugin release landed ${when}; the plugin releases at most once a day, from the daily release ` +
    `train, with no go (release-deploy RELEASE-PATH § Plugin releases, DISC-526). Leave this work merged on main for the train. ` +
    (id ? `${id} is not a message Jarrad wrote in this thread. ` : "") +
    `Only a release he asked for now in this thread goes early: put DISCIPLINE_RELEASE_NOW=<his message id> on the commit command.`;
}
