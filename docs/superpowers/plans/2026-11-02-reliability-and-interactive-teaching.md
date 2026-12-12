# Canvas Atlas reliability and interactive teaching — approved implementation
Date: 2026-11-02. User approved the seven-phase plan in chat with "continue".

## Binding constraints
Work in the current checkout, preserve detailed teaching and existing providers/renderers/voice features. Preserve saved data and child-safety review; no blanket weakening, no raw unreviewed content displayed. No dependency changes or renderer rewrite required. Do not publish or push. Prepare a verified candidate before replacing the installed app. Existing dirty files are the baseline, not disposable work.

## Tasks and acceptance
1. Baseline/profile: snapshot source and SQLite/materials/notes, validate backup, expose active version/profile, reliable launch selection. Original 34 lessons and audit 1 lesson must survive.
2. Voice/material workflows: actionable microphone setup, request-bound recognition cancellation, restored material library with explicit selection, extraction-to-roadmap guidance and page ranges. Test both dictation entry points and PDF import→course→lesson→restart.
3. Safety/providers/course: bounded cumulative large-input review preserving all new language and original intent; no duplicate notes context; complete graph validation inside repair; cancellation through ChatGPT auth/catalog; terminal stream membership consistency; educational safety false-positive regressions.
4. Visual correctness: natural animation intent, spatial/periodic motion assessment, rotational fit, math clipping and ID namespaces. Reproduce each bug RED then GREEN.
5. Interactive teaching/personalization: pedagogical visual requirements, meaningful exploration controls, consistent visible labels/state feedback, durable explicit learning preferences in teaching context without shortening output.
6. Performance: admission/first-useful-output metrics, asynchronous catalog refresh, metadata-only history lists/recent event query, unchanged-source index reuse, budget accounting, caches for unchanged rendering work. Measure local work without claiming live speedup.
7. Validation/release: targeted regressions then full types/lint/tests/build/packaged flows. Inspect actual rendered output, keep human device/live teaching audit explicit. Notes retention and course progress DTO consistency included.

## Implementation ownership
Root: profile/build/launch, App/material UI, IPC/preload/shared protocol integration, course/notes, learner preferences, persistence/context performance, packaging.
Visual implementer: visual-requirements.ts, scene timeline/readability, math-model.ts, renderer visual caching, corresponding tests; propose cross-file teaching requirements for root.
Voice implementer: useVoice/localSpeech, voice service/worker/process/contracts, tests; send exact shared IPC signatures to root.
Safety/provider implementer: safety/guardian/contracts, learner-safety, chatgpt-auth/provider/tool-stream and relevant tests. Root coordinates context and diagnostics integration.

## Verification policy
Use existing dependency versions. Regressions for material logic changes. Run targeted tests with bounded workers to avoid spurious simulation watchdog failures. No paid provider/hardware claims from fixtures. Every final artifact must map to the tested source and named profile.
