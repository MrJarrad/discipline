# Figma-contracted UI reviews: the parity pair

When a UI AC is contracted against a Figma design (the design is the spec, not just
inspiration), a review checks four parity classes from files: **geometry, node presence,
copy and tokens**. Each row's evidence is a **matched pair**: the Figma side (the frame
exported as PNG via the REST API, or its export JSON) beside the built side (the rendered
page at the same viewport and **matched dimensions**, or its source). One side with a verbal
"matches the design" claim is not verified.

**Look is not in the pair.** How the build looks is proven by the link and judged by the
operator (`doer-rules.md` § Fixed evidence return); no pair is built to prove it.

- **Exempt:** media-slot content (photos, video, user-generated imagery) where the design
  frame uses placeholder art — compare composition/layout, not the placeholder pixels.
- **Pairs are agent evidence** — they live with the AC verification. The operator gets a
  preview link, never a pair of attachments to eyeball.
