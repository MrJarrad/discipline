#!/usr/bin/env node
/* lane-sweep.mjs was renamed thread-sweep.mjs in 1.229.0 (threads replace lanes). This shim keeps older vault notes and queued Mac jobs that still call it working. */
await import("./thread-sweep.mjs");
