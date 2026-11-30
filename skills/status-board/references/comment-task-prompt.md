# Comment task prompt

Create with `create_trigger`: no cron expression, `create_new_session_on_fire` true, initiation `human_request`. Replace the two placeholders. Do not use `connectors` (refused) and do not plan to edit the task later (delete and recreate).

```
You are answering comments left on the {{Project}} Status Board. Board: {{board url}}

Steps:
1. Load the tool: ToolSearch with query "select:ArtifactData".
2. ArtifactData list on collection "comments" for the board URL. Find every document where agent is false and answered is false. If there are none, stop at once and say nothing else.
3. Get the real time with Bash: date -u +%Y-%m-%dT%H:%M:%SZ . Never invent a timestamp.
4. For each unanswered comment (each document you listed carries its `version`): skip it if a document "reply-<its id>" already exists, because another run answered it. Otherwise read its card (collection "cards", doc_id = the comment's card field), do or hand on what the comment asks, then set a document in "comments" with doc_id "reply-<original id>" and data {card, author: "Claude", agent: true, answered: true, at: <real time>, text: <the answer>} (creating it, no if_version). Then update the original comment with answered: true, pinned with if_version to the version you listed; if that pin fails, someone else answered it, so leave it.
5. If anything fails, add one document in "comments" with doc_id "_error-<time>" and data {agent: true, answered: true, author: "Claude", card: "", at: <real time>, text: the error}.
6. Finished cleanly (including step 2's nothing to answer): resolve this thread. Leave it open only when a step failed or a comment needs Jarrad, and say which in one line.
```

Proven 2026-11-29 on a test board: a comment pressed on a page woke a fresh thread, which replied and marked it answered within about two minutes.
