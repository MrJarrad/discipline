#!/usr/bin/env node
/* Interrupt (Claude Code 2.1.335, DISC-485): fires when a turn is stopped and says who stopped it. This hook decides nothing and
   prints nothing: its record is the line run-hook.mjs already writes for every run, which on an Interrupt carries source (user,
   session, system), reason (stop, permission_denied, rewind, other) and via. usage-facts.mjs reads those lines into the thread's
   usage row as `interrupts`, so the Dependability page and the weekly review can see how often Jarrad stopped a thread. */
process.exitCode = 0;
