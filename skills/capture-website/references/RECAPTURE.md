# Re-capture — diff by layer

When re-capturing a previously captured reference, diff against the banked folder rather than starting fresh. Classify each delta by the same layer logic: token value moved / role re-mapped / component re-bound / anatomy changed / one-off. A redesign and a token tweak look identical in a screenshot but demand different analysis depth. Supersede the prior `<slug>-analysis.md`, don't overwrite it silently.

Scripted artifacts (`tokens.json`, `geometry.json`) must serialize in a stable order —
sort by selector/DOM-path, not walk order — so `git diff` on a recapture shows only real
deltas from reorder churn. If capture.mjs doesn't already guarantee this, treat
non-deterministic ordering as a script defect to fix before trusting a diff.
