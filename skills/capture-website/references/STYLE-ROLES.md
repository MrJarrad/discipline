# Serializing the style layer: style-roles.json

**Serialize the style layer as `style-roles.json`, not just prose — this is mandatory,
not optional.** Run:

```
node scripts/build-reference-tokens.mjs <capture-dir> <capture-dir>/style-roles.json <name> <source-url> [MARKETING|APP|DOCS]
```

This reads the Stage 1 artifacts already banked in `<capture-dir>` (`tokens.json`,
`geometry.json`, `scripts.json`, `styles/*.css`, `motion-samples.json`) and assembles them
into `schemas/reference-tokens.schema.json` (v1) — typed rows for `typeRoles`,
`spacingScale`, `palette`, `radii`, `motionVocabulary` (declared CSS transitions/animations
merged with `motion-samples.json`'s measured ones — `observed: true` when live sampling
actually caught it firing, `declared: true` when the cascade merely states it, both when
proven), and `stack` (framework/meta-framework/animation-library/scroll-tech detection from
`scripts.json`'s bundle URLs — Next/Nuxt/Astro, React/Vue, GSAP/Framer Motion/Lenis/
ScrollMagick, or a plain CMS stack — another axis capture-figma has no equivalent of, since
it never sees a runtime or a script tag). `<slug>-analysis.md`'s prose still carries the narrative
(why it matters, the honest gaps, the soft layers) — `style-roles.json` is what lets a
script gap-compare this reference against another token set without an LLM re-reading that
prose. A capture without a `style-roles.json` sidecar is not Stage-2-complete.
