# Teaching latency implementation plan

**Rollback requested after 0.7.1:** the user prefers the original detailed teaching behavior. Version 0.7.2 restores the previous runtime and keeps the clinical-biology correction. This plan is historical; do not reapply its performance changes without new authorization.

Approved by the user on 2026-11-01. Execute in the current checkout, preserving existing work. Spec: `docs/superpowers/specs/2026-11-01-teaching-latency.md`.

1. Add bounded metadata-only stage timings for input review, provider generation/output review, retrieval, visual preparation and readiness. Exclude prompts, keys, raw errors and model reasoning; diagnostics must not change behavior.
2. Add RED/GREEN safety tests and replace redundant task content review with an exact receipt after comprehensive authorization. Preserve original/context checks and async bindings. Update the biology policy and all conflicting prompts/tests; no keyword-only ALLOW.
3. Add retrieval equivalence/performance regressions. Reuse exact unchanged source indexes, query bounded provider history efficiently and eliminate repeated full-payload serialization while preserving byte-equivalent context.
4. Prefetch first approved unheard audio concurrently with the visual barrier. Test no playback/evidence before visual readiness and cancellation on pause, failure, replacement and disposal.
5. Give honest preparation-stage feedback and prefer a complete initial step without reducing answer depth. Retain atomic validation/preflight and backward-compatible multi-step handling.
6. Run focused/full tests, types/lint/build and strict UI audit. Compare baseline/current native synthetic timing/call counts, identify limits of those measurements, then package a separate 0.7.1 installer and run native acceptance. Normal-close/install, compare hashes and verify Start activation. Update documentation, without publishing/pushing.

Completed: 946 automated tests passed/one optional skipped; 20 packaged desktop tests passed; types/lint/build/strict UI audit passed. Controlled native fixture reduced four model round trips to three while keeping the same model, answer and independent output review. Full clinical teaching with PCM narration passed for Gemini and Groq. Installed 0.7.1 EXE/ASAR match the tested build and the Start shortcut opened the app. See `docs/teaching-speed-validation-2026-11-01.md` for evidence, synthetic-measurement limits and hashes.
