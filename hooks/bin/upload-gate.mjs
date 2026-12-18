#!/usr/bin/env node
/* UserPromptSubmit (prompt) + Stop (stop) — DISC-543. Bank-on-receipt (vault CLAUDE.md: anything uploaded or pasted is filed in the
   vault the same turn, before it is used) rested on the thread remembering. A project thread's prompt is plain text: Claude Code's
   `attachments` list is empty there (DISC-540, 18 Dec 2026), and the upload is named only by the harness's untrusted-uploads block
   and an "also saved at" line, each giving a staged path under /mnt/user-data/uploads/ (a project-files copy sits under
   /mnt/project-files/uploads/hearth/). So this matches those paths, never the block's wording.
     prompt  a prompt naming staged paths is told to file each one in the vault this turn, and the text around the first path is
             kept in ~/.claude/upload-prompts.jsonl (the real wording, for the next change to read).
     stop    the latest turn named a path and no call since copied or wrote it into the vault (one cp, mv, Write or Edit naming the file's id and a
             vault path) holds the turn once. stop_hook_active, an unreadable transcript or any error -> silent exit 0. */
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, extname, join } from "node:path";

const PATH = /\/mnt\/(?:user-data|project-files)\/uploads\/[^\s"'<>)\]`]+/g;
const VAULT = /jhd-vault|JHD\/vault|\/vault\/|vault-write/;
const COPY = /\b(cp|mv|rsync|install|ln|tee)\b/;
const LOG = () => process.env.DISCIPLINE_UPLOAD_LOG || join(homedir(), ".claude", "upload-prompts.jsonl");
const idOf = (p) => basename(p, extname(p));

export const uploadsIn = (text) => [...new Set(String(text || "").match(PATH)?.map((p) => p.replace(/[.,;:]+$/, "")) ?? [])];

const userText = (e) => (e?.type !== "user" || e.isMeta ? null : typeof e.message?.content === "string" ? e.message.content
  : Array.isArray(e.message?.content) && !e.isMeta && !e.message.content.some((p) => p?.type === "tool_result") ? e.message.content.map((p) => p?.text || "").join("\n") : null);

/* The staged paths the latest user turn named that no later call filed in the vault. */
export function unfiled(entries) {
  let at = -1;
  entries.forEach((e, i) => { if (userText(e) !== null) at = i; });
  if (at < 0) return [];
  const paths = uploadsIn(userText(entries[at]));
  const calls = entries.slice(at + 1).flatMap((e) => (Array.isArray(e?.message?.content) ? e.message.content : []))
    .filter((p) => p?.type === "tool_use" && /^(Write|Edit|Bash)$/.test(p.name))
    .flatMap((p) => (p.name === "Bash" ? String(p.input?.command || "").split(/&&|\|\||;|\n/).filter((c) => COPY.test(c)) : [JSON.stringify(p.input || {})]));
  return paths.filter((p) => !calls.some((c) => c.includes(idOf(p)) && VAULT.test(c)));
}

function main(mode) {
  let input; try { input = JSON.parse(readFileSync(0, "utf8")); } catch { return; }
  if (mode === "prompt") {
    const paths = uploadsIn(input.prompt);
    if (!paths.length) return;
    try {
      const i = input.prompt.indexOf(paths[0]);
      const file = LOG(); try { mkdirSync(dirname(file)); } catch { /* exists */ }
      appendFileSync(file, JSON.stringify({ t: new Date().toISOString(), session: input.session_id || "", text: input.prompt.slice(Math.max(0, i - 300), i + 300) }) + "\n");
    } catch { /* logging never changes the outcome */ }
    process.stdout.write(`Upload check (DISC-543, bank-on-receipt): this message carries an upload at ${paths.join(", ")}. Before you use it, file it in the vault this turn (the vault-write skill; the copy goes in the vault worktree and keeps the upload's id in its name) — this turn is held at its end (it holds once).`);
    return;
  }
  if (input.stop_hook_active || !input.transcript_path) return;
  let left; try { left = unfiled(readFileSync(input.transcript_path, "utf8").split("\n").filter(Boolean).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } })); } catch { return; }
  if (left.length) process.stdout.write(JSON.stringify({ decision: "block", reason: `Stop check (DISC-543, bank-on-receipt): this turn's message carried an upload that no call has filed in the vault: ${left.join(", ")}. Copy each into the vault worktree now (vault-write; keep the upload's id in the file name) and commit it, or, if it is not something to keep, say so in one line. This check holds the turn once.` }));
}

if (process.argv[1]?.endsWith("upload-gate.mjs")) main(process.argv[2]);
