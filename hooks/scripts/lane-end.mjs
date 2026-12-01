#!/usr/bin/env node
/* lane-end.mjs was renamed thread-end.mjs in 1.229.0 (threads replace lanes). This shim keeps older vault notes and queued Mac jobs that still call it working. */
await import("./thread-end.mjs");
