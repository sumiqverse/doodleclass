# Canvas Atlas Teaching and Animation Refinement Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans after user approval. Implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Status:** APPROVED FOR IMPLEMENTATION by the user on 2026-11-01. Tasks 1–9 are integrated. Task 10 automated candidate verification is complete: 1,087 Vitest checks passed (one optional skip), 20 native cases passed, and type checking, lint, build and packaging passed. Live-provider comparison and the user's teaching audit remain pending. Actual evidence and limitations are recorded in [the validation report](../../teaching-animation-refinement-validation-2026-11-01.md). The unchecked procedural lists below preserve the approved execution template; they are not a claim that the implementation has not begun.

**Goal:** Fix the audited animation/playback failures and deliver reliable motion, learner-controlled exploration, readable diagrams, grounded experiments, honest loading feedback and precise safety while preserving detailed teaching.

**Architecture:** Extend the current Electron/React teaching pipeline and canonical scene evaluator. Keep narrated progress and immutable accepted beats authoritative; a separate local visual clock handles silent exploration. Centralize animation requirements, bounded repair, checked timing and experiment observation at existing protocol/coordinator/runtime boundaries.

**Tech Stack:** Existing TypeScript, Electron, React, SQLite, Zod, Konva/react-konva, Rough.js, KaTeX, Three.js, JSXGraph, Matter.js, QuickJS, local Kokoro/Whisper and ElevenLabs; current ChatGPT/Gemini/Groq adapters; Vitest and Playwright. No new dependency or version upgrade is planned.

**Spec:** ../specs/2026-11-01-teaching-animation-refinement-design.md

**Repository:** C:/Users/DoodleClass Author/Desktop/akki hacks/learner guide/living-canvas

## Global Constraints

- User approval is required before application code, tests, dependencies, builds or installation are changed/executed for this update.
- Installed 0.7.2 is the starting point; preserve the restored substantive multi-step teaching and current clinical academic-biology policy.
- Two accepted queued beats maximum; at most two additional generation requests per user action. When two valid explanations fill the batch, repair visual material on the final step while preserving its narration/chunks/concept/sources/next exactly; never truncate either step or add a third. No automatic retry on rate limits, authentication, safety failure or cancellation.
- Keep all current admission/content/output safety checks and sandbox resource limits; publish no unreviewed output.
- Exploration speed presets are exactly 0.5× / 1× / 1.5× / 2× and do not change narration speed.
- A visual-completion tail is bounded to 60,000 ms; pause/cancellation always apply.
- Real heard chunks remain the only narrated completion evidence. Exploration must never fabricate presentation receipts, coverage or mastery.
- Retain the existing one-next-chunk TTS prefetch limit. No speculative model requests, unreviewed speech, silent provider/model fallback or shorter-answer mode.
- Existing saves must load; new fields are optional/versioned; never overwrite learner edits or narrated checkpoints with exploration state.
- Use isolated test profiles. Real provider samples are small, explicitly agreed, and distinguished from synthetic fixtures.
- Candidate release target: 0.8.0 under release/teaching-refinement. Keep 0.7.2 rollback artifacts; no automatic Git push, release publication or history rewrite.
- Pre-existing working-tree edits belong to the user/current baseline. Record them first; never reset or broadly stage them as part of this update.

## Review Focus

1. Mute, unavailable native speech and Pause during pending preparation must preserve control and honest progress — Tasks 3–4.
2. A partly valid response, late-boundary cue, huge valid duration or exhausted repair budget must not silently lose requested motion — Tasks 1–3.
3. An experiment control still settling when a question is sent must not leak stale values/measurements into the answer — Task 7.
4. First-frame numeric labels and later malicious/new prose must receive appropriate approval before rendering, including after policy/provider changes — Task 5.
5. Old lessons, user annotations, no-WebGL/reduced-motion systems and several old packaged builds must retain safe recovery — Tasks 4, 6, 9–10.

## Execution order and review gates

One coordinated update, not independent competing rewrites:

- Foundation: Tasks 1–2.
- Playback and safety: Tasks 3–5; review these contracts before UI integration.
- Teaching usefulness: Tasks 6–7.
- Loading and distribution: Tasks 8–9.
- Complete regression, human teaching audit and candidate: Task 10.

Keep shared-file edits sequential. Independent reviewers may inspect playback, safety and provider compatibility in parallel. After approval, begin with a read-only baseline inventory and normal verification; make scoped local checkpoints after reviewable tasks without including unrelated existing edits.

## File responsibilities

Existing owners:
- packages/protocol/src/core.ts, playback.ts, visuals.ts and index.ts: validated bridge/content/storage contracts.
- apps/desktop/src/main/ipc-router.ts and preload/app-bridge.ts: desktop validation and transport.
- main/ai/lesson-coordinator.ts: request lifecycle, staging, repair, persistence and presentation.
- main/ai/provider-manager.ts: selected-provider execution and reviewed output.
- main/safety/guardian.ts and main/sandbox/sandbox-window.ts: exact approval and admitted simulation frames.
- packages/scene/src/timeline.ts: the canonical visual evaluator.
- renderer/useLessonPlayback.ts and audioPlayback.ts: genuine narration and presentation lifecycle.
- renderer/App.tsx: connect focused controllers to the existing screen; avoid growing a second renderer here.
- renderer/SceneCanvas.tsx, visuals/VisualStage.tsx and visual-adapters.ts: drawing, readiness, emphasis and fallback.
- renderer/useSimulation.ts, existing controls/MathExplorer, packages/simulation: authoritative experiment operations.
- packages/teacher/src/index.ts and visual-instructions.ts: detailed source-grounded teaching context and visual guidance.
- main/storage/session-repository.ts: backward-compatible snapshots and separately validated exploration state.

Proposed focused additions:
- main/ai/visual-requirements.ts: intent resolution and meaningful-motion assessment.
- main/ai/preparation-batch.ts: request-scoped acceptance/repair state.
- packages/scene/src/visual-schedule.ts: canonical cue scheduling and explicit elapsed-time evaluation.
- renderer/useVisualExploration.ts and learning/AnimationControls.tsx: local non-narrated replay controls.
- packages/scene/src/readability.ts: bounded geometry/readability diagnostics.
- packages/protocol/src/exploration.ts: optional versioned local exploration snapshot.
- main/ai/experiment-observation.ts: exact checkpoint observations.
- main/ai/preparation-diagnostics.ts: bounded redacted timing data.
- scripts/write-current-build.mjs and scripts/resolve-current-build.ps1: verified packaged-target manifest.

### Task 1: Explicit animation requirement and regression fixtures

**Files:** Modify protocol/core.ts, protocol/index.ts, main/ipc-router.ts, preload/app-bridge.ts, renderer/App.tsx, main/app.ts, main/sandbox/sandbox-window.ts, packages/simulation/src/model-runtime.ts and teacher/visual-instructions.ts. Create main/ai/visual-requirements.ts. Extend tests/unit/path-motion-contracts.test.ts, tests/unit/teacher.test.ts, tests/unit/model-runtime.test.ts and tests/integration/desktop-coordinator.test.ts.

**Interfaces:** Add optional `visualIntent?: 'animate'` to sendMessage. Proposed helpers:
- `resolveVisualRequirement(text: string, visualIntent?: 'animate'): 'standard' | 'animation'`
- `assessMotion(beats: TeachingBeat[], baseline: SceneEntity[], evidence: ExperimentMotionEvidence[], requestKey: string): MotionAssessment`
- `ExperimentMotionEvidence = { artifactId: string; artifactDigest: string; initialControlsDigest: string; runId: string; requestKey: string; sampledTicks: number[]; status: 'changing' | 'static' | 'inconclusive'; validated: boolean }`
- Change the existing prepareSimulation callback to `prepareSimulation(beat: TeachingBeat, signal: AbortSignal, requestKey: string): Promise<{ beat: TeachingBeat; motionEvidence?: ExperimentMotionEvidence }>`; app.ts/runtime are its authoritative producer. Request keys bind epoch, provider scope and current lesson snapshot.
- `MotionAssessment = { status: 'satisfied' | 'missing' | 'inconclusive'; diagnostics: string[] }`; only changing exact-run evidence satisfies experiment motion. Static requires structural proof; finite sampling without change is inconclusive.

- [ ] Write failing cases for static output to Animate; highlight/camera-only output; zero-distance path/unchanged tween; closed path with different intermediate points; static introduction plus valid animation; visible moving target; direct typed “Please animate this”; negative/quoted/general animation questions.
- [ ] Run `npx vitest run tests/unit/path-motion-contracts.test.ts tests/unit/teacher.test.ts tests/integration/desktop-coordinator.test.ts`; verify the new behavior cases fail for the expected reason.
- [ ] Implement validated intent transport and assess the whole prepared response. Include intent in request admission/scope. When animation is required, use an isolated preflight run for at most 30 ticks at LIMITS.fixedDt within LIMITS.watchdogMs; apply only actual planned control cues. Compare admitted visible frames, bind evidence to the exact artifact/initial controls/request, dispose the probe and keep the approved initial state for real playback. Return inconclusive for delayed onset/cues or exhausted sampling/watchdog limits; 30 fixed ticks are only 0.5 simulated seconds and do not prove absence of motion. Use the same bounded repair budget to request a verifiable declarative alternative or expose explicit recovery. No extra motion sampling for ordinary static teaching. Test delayed onset beyond 0.5 seconds, later planned cues, stale same-ID artifacts, different controls/request/provider, cancellation, timeout and no leakage of sampled state. Ordinary questions retain static-output support.
- [ ] Repeat the targeted command; check PASS and that existing static lessons remain valid.
- [ ] Review a scoped diff; document the contract for Task 2 and take a scoped local checkpoint.

### Task 2: Repair missing/failed motion without losing successful steps

**Files:** Modify main/ai/lesson-coordinator.ts and protocol/core.ts; create main/ai/preparation-batch.ts. Extend tests/integration/desktop-coordinator.test.ts, lesson-continuation.test.ts and provider integration suites.

**Interfaces:** `PreparationBatch` tracks accepted candidate fingerprints/call IDs, accumulated scene, failures, motion requirement, provider scope and additional-call count. `acceptCandidate(...)`, `needsRepair()`, `repairFeedback()` and `finish()` return validated state, never provider calls. Add backend-owned `retryAnimation({ sessionId, token }): Promise<void>` and an opaque, single-use token tied to unchanged session/epoch/scope.

- [ ] Write failing cases: valid static + invalid moving sibling; valid intro + repaired motion; duplicate successful calls; two static candidates with animation required; exactly two repair requests maximum; exhausted repair still preserves a valid explanation; explicit retry does not duplicate student/tutor messages or already heard content.
- [ ] Add cancellation, changed scene, changed provider/model/key, stale retry and rate-limit cases. Verify no repair occurs after those invalidations.
- [ ] Run `npx vitest run tests/integration/desktop-coordinator.test.ts tests/integration/lesson-continuation.test.ts` and the affected provider integration files; observe expected failures.
- [ ] Implement request-scoped staging and retain successful tool results. If two valid static steps already occupy the batch, request a replacement final candidate with identical narration, chunk IDs/text, concept, source references and next action; validate only its changed visual/experiment material and replace the staged slot atomically. Never drop either explanation or append a third beat. Test exact substantive narration retention, including repairs that try to alter it. Publish only after safety/validation/repair decisions. On exhaustion expose the fixed partial-failure message and explicit Retry animation while retaining both original valid steps.
- [ ] Repeat targeted tests; assert request counts, no duplicate commits/presentations and correct tool feedback for ChatGPT, Gemini and Groq.
- [ ] Review the failure/partial-success paths and take a scoped local checkpoint.

### Task 3: Deterministic timing, real completion and authoritative Pause

**Files:** Create scene/src/visual-schedule.ts; modify scene/src/timeline.ts, scene exports, protocol/playback.ts, renderer/useLessonPlayback.ts, audioPlayback.ts, App.tsx and storage/session-repository.ts. Extend visual-timeline.test.ts, playback-envelope.test.ts, useLessonPlayback.test.tsx, audioPlayback.test.ts and playback-progress.test.ts.

**Interfaces:**
- `ResolvedVisualSchedule = { durationMs: number; chunkStartsMs: Record<string, number>; chunkDurationsMs: Record<string, number>; cues: Array<{ cueId: string; startMs: number; endMs: number }>; estimated: boolean }`
- `resolveVisualSchedule(beat: AdaptedTeachingBeat, chunkDurationsSeconds: Record<string, number>): ResolvedVisualSchedule`
- `evaluateVisualFrameAtTime(beat: TeachingBeat, elapsedMs: number, baseline: VisualBaseline, schedule: ResolvedVisualSchedule): VisualFrame`
- Retain the existing evaluateVisualFrame API as a compatibility wrapper.
- Add optional checkpoint timing metadata `visualTiming?: { version: 1; elapsedMs: number; chunkDurationsSeconds: Record<string, number>; phase: 'narration' | 'tail' }`; validate IDs, duration bounds and ownership against the accepted beat.

- [ ] Pin final-chunk end + 1,000 ms motion, 60,000 ms motion with short audio, actual/estimated duration changes, zero duration, interrupted tail, native-speech capability handling and old checkpoints without timing fields.
- [ ] Pin deferred prepare → Pause → resolve: no speech/motion restart or receipt. Pin stale completion after navigation and after voice/provider changes. Add close/reopen and follow-up branch-return cases during an unfinished visual tail: restore its elapsed visual timing, skip genuinely completed narration without replay, finish remaining cues, and issue no premature receipt. Own these cases in playback-recovery.spec.ts and branch-grounding-regressions.test.ts.
- [ ] Run targeted timeline/playback/receipt tests and confirm new cases fail.
- [ ] Implement one scheduler, real audio acknowledgement plus bounded visual tail, and explicit capability errors for unsupported synchronized native speech. Keep the last correct frame and all pause/cancel boundaries; never forge heard chunks.
- [ ] Make preparation completion respect intervening pause/cancellation and ensure App pump checks the same epoch/session/pause state before calling play.
- [ ] Repeat tests; require every required cue genuinely complete before a successful presentation receipt. Include tests/integration/teaching-domains.test.ts to preserve exact cue timing, experiment inputs, deterministic replay and unchanged accepted geometry through the existing evaluateVisualFrame compatibility wrapper. Review renderer/coordinator/storage agreement and take a scoped checkpoint.

### Task 4: Independent animation exploration and controls

**Files:** Create renderer/useVisualExploration.ts, learning/AnimationControls.tsx and protocol/exploration.ts. Modify protocol/core.ts/index.ts, ipc-router.ts, app-bridge.ts, App.tsx, PlaybackControls.tsx, styles and session-repository.ts.

**Interfaces:**
- `VisualExplorationOptions = { beat: AdaptedTeachingBeat; baseline: VisualBaseline; schedule: ResolvedVisualSchedule; initialElapsedMs?: number; reducedMotion: boolean }`
- Controller exposes prepare, play, pause, replay, setRate, setLoop and stop plus current frame/time/status; it has no progress/continuation callbacks.
- `VisualExplorationSnapshot = { version: 1; beatId: string; elapsedMs: number; rate: 0.5 | 1 | 1.5 | 2; loop: boolean }`
- `classifyExploration(beat: AdaptedTeachingBeat, activeSimulation?: SimulationCheckpoint): 'diagram' | 'experiment' | 'none'`; inherited active simulations count as experiments.
- The local controller runs only declarative-only diagram beats. Its evaluator outputs must never drive simulationTargetTick or experimentCues. Experiment mode delegates to the existing useSimulation Run/Reset/input owner after pause/settle; no second simulation driver is introduced.
- Bridge/repository `saveVisualExploration({ sessionId, snapshot })`; LessonSession has optional visualExploration. Validate against an existing accepted diagram beat; reopen paused with loop inactive. Experiment persistence remains the existing committed SimulationCheckpoint.

- [ ] Add controller/component cases: closed orbit visibly changes at intermediate times; replay/speed/loop produce zero model/TTS requests and zero narration/progress writes; pause freezes the pose; repeated loops have no drift; no state-changing experiment cue is looped.
- [ ] Add declarative mute handover, unavailable-voice exploration, explicit narrated Resume, session/edit/question interruption, reduced motion and keyboard tests. For active/inherited experiments, assert pause+settle and transfer to existing Run/Reset ownership only; no automatic run, duplicate ticks or local-clock experiment cues. After any experiment tick/control change, Resume must invoke Task 7 exact-state follow-up while preserving the original narrated branch checkpoint; old narration must not resume against altered state.
- [ ] Run the focused new controller/component tests and existing App/useLessonPlayback suites; observe failures.
- [ ] Implement controls beside the existing playback row with clear “Animation exploration” state. Keep narrated Replay and speech speed separate. Stop clocks on hidden/unmounted views; preserve learner annotations and immutable teacher baseline.
- [ ] Persist only separately validated exploration state/preferences. Add old-save/new-save/reopen tests and verify no auto-start/no overwritten narrated checkpoint.
- [ ] Repeat tests and review the no-progress/no-provider-call invariants before checkpointing.

### Task 5: Harmless numeric labels with exact frame safety

**Files:** Modify main/sandbox/sandbox-window.ts and main/safety/guardian.ts/contracts.ts only as required; create main/safety/numeric-frame-continuation.ts. Extend intent-guardian.test.ts, guardian-boundaries.test.ts, learner-safety-sandbox.test.ts and existing sandbox integration tests.

**Interfaces:** An internal initial-frame approval record is keyed by artifact digest, policy/provider identity, active request/run and validated initialization/checkpoint inputs. It stores the exact approved preflight frame and is never a renderer-granted capability. Add `assertNumericFrameContinuation(previous: SimulationResult, next: SimulationResult): void` in the new scoped module: compare text/labels/string measurements by stable identity; permit finite numeric-token substitutions only when literal wording and units remain identical; do not treat digits inside chemical names/identifiers as numeric slots. Generic SafetyGate derive remains unchanged and cannot substitute for this stricter simulation rule.

- [ ] Add failures for an approved program's first “Energy: 2.00 J” frame; subsequent numeric change; changed units/prose; harmful labels; local explicit rejection; mismatched artifact/policy/provider/run; unavailable review; canceled review and first-frame exposure.
- [ ] Assert one additional initial review maximum on a derivation miss, exact approved preflight reuse, zero classifier calls for ordinary numeric frames and no unreviewed frame publication.
- [ ] Run `npx vitest run tests/unit/intent-guardian.test.ts tests/unit/guardian-boundaries.test.ts tests/unit/learner-safety-sandbox.test.ts`; confirm expected failures.
- [ ] Retain deterministic derive for the initial frame; on an eligible derivation miss add a bounded existing-service review before display and bind/reuse the exact result. For continuations, first apply the scoped numeric-only guard, then derive from approved frame/artifact under unchanged scope. Pin cases that generic derive would otherwise accept by substring/concatenation: changed units, reused approved words forming new prose and new text-bearing entities. These must require explicit recovery/review. Failed/unavailable approval pauses with the last approved scene.
- [ ] Run the targeted tests plus academic-biology and explicit-content suites. Verify clinical reproduction remains eligible while sexualized and other prohibited requests remain blocked.
- [ ] Obtain an independent safety review before checkpointing; no broad source-text/template exemption.

### Task 6: Readable diagrams and meaningful staged emphasis

**Files:** Create scene/src/readability.ts; modify SceneCanvas.tsx, visuals/VisualStage.tsx, visual-adapters.ts, teacher/visual-instructions.ts and main/ai/visual-requirements.ts. Extend SceneCanvas.test.tsx, visual stage tests, path-motion-contracts.test.ts and visual-lesson.spec.ts.

**Interfaces:** `assessSceneReadability(entities: SceneEntity[], cues: VisualCue[]): Array<{ code: 'label-size' | 'extreme-spread' | 'invalid-bounds'; entityId?: string; message: string }>`. Renderer uses actual viewport/measurements for fit; server diagnostics never claim universal legibility from geometry alone.

- [ ] Add filled-text highlight, equation emphasis, long labels, wide motion bounds, stable fitting during motion, progressive visibility, learner annotations, resize and no-WebGL cases.
- [ ] Run focused scene/renderer tests, confirming the reproduced filled-text problem and new layout cases.
- [ ] Make emphasis visible for filled text without rewriting accepted labels. Reuse existing tokens and add shape/border emphasis where colour alone is insufficient.
- [ ] Improve generation guidance for stable references, measured object counts, colour/quantity consistency and progressive explanations. Feed gross readability diagnostics into the same bounded repair budget; do not add another unbounded loop.
- [ ] Verify 1280×720 and 1920×1080 views, keyboard access, reduced motion, original 2D fallback, source citations and no camera refit on every frame.
- [ ] Review captured examples for orbit, graph, biology process and history timeline; checkpoint the scoped result.

### Task 7: Questions about the exact committed experiment

**Files:** Create main/ai/experiment-observation.ts; modify protocol/core.ts, renderer/useSimulation.ts, App.tsx, sandbox-window.ts, lesson-coordinator.ts, teacher/index.ts and session-repository.ts as required. Extend model-runtime.test.ts, branch-simulation-return.test.ts, supplied-source-regressions.test.ts, session-storage.test.ts and visual-models.spec.ts.

**Interfaces:** `ExperimentObservation = { artifactId: string; artifactDigest: string; tick: number; controls: Record<string, number | boolean | string>; measurements: Record<string, number>; validation: SimulationArtifact['validation'] }`. Backend `captureExperimentObservation(session: LessonSession, signal: AbortSignal): Promise<ExperimentObservation | undefined>`; teacher context gains an optional bounded observation argument. Extend buildLessonContext, the injected Teacher interface in lesson-coordinator.ts, and its runtime call site with the same fifth optional argument. Keep at most LIMITS.controls controls and 32 finite measurements, and cap the serialized observation at 24 KiB within the existing 64 KiB context budget. For a question about the active experiment, reserve that observation before optional conversation/history; preserve required source evidence and validate citations only against supplied excerpts. If the required observation and evidence cannot fit, give actionable feedback rather than silently dropping them.

- [ ] Add pending slider/drag → immediate question; last rejected input; reset; stale artifact/other lesson; missing/nonfinite measurements; illustrative-versus-checked status; save/reopen and branch return.
- [ ] Assert that the question sees the saved tick/final controls, never an older cached frame or arbitrary renderer measurement. Capture is frozen at submission and included in admission/context. Extend tests/unit/teacher.test.ts and supplied-source-regressions.test.ts with combined near-64-KiB source/history/observation cases: keep the current observation and required grounding, accurately flag omitted optional context, reject invented citations, and propagate the fifth context argument through the injected coordinator interface.
- [ ] Run targeted experiment/storage/context tests and confirm expected failures.
- [ ] Pause, settle and successfully save before asking. Resolve the observation from the exact committed checkpoint and matching approved runtime result; render that checkpoint without advancing it when a fresh observation is necessary. Do not expose guest state/source or create a hidden new experiment.
- [ ] Add a clear question action near supported controls; retain the ordinary question box. Include units/assumptions/validation status and request the learner's desired depth rather than forcing a short response.
- [ ] Verify existing trusted graph and mechanics examples, unsupported-topic fallback, finite limits, deterministic reset, source-grounded answer and saved control restoration; checkpoint.

### Task 8: Truthful stages, actionable recovery and safe measured loading improvements

**Files:** Create main/ai/preparation-diagnostics.ts. Modify protocol/core.ts, main/ai/provider-manager.ts, lesson-coordinator.ts, renderer/App.tsx, audioPlayback.ts, useLessonPlayback.ts and existing status/voice components. Extend provider/coordinator/renderer suites; add tests/unit/preparation-diagnostics.test.ts.

**Interfaces:** Add preparation event `{ type: 'preparation'; sessionId: string; epoch: number; requestId: string; stage: 'checking-request' | 'finding-material' | 'generating' | 'reviewing-answer' | 'validating-visual' | 'repairing'; attempt: number; elapsedMs: number }`. Add optional stable public error code/retryable/retryAfterSeconds fields while retaining legacy messages. Voice/local visual stages come from actual local operations.

- [ ] Test stage ordering, stale events, cancellation, repair visibility, rate limit versus quota, retry-after, unsupported voice recovery and partial animation failure.
- [ ] Test diagnostics exclusion of keys/prompts/narration/raw output; bounded records; monotonic durations; at most one next-chunk prefetch and no speculative model or unapproved speech.
- [ ] Run focused provider/coordinator/renderer/diagnostics suites and confirm failures for the new contract.
- [ ] Instrument actual lifecycle boundaries; use fixed learner-friendly messages and the existing actionable error controls. Keep original provider/model metadata accurate.
- [ ] Establish a baseline with identical model/settings/scenarios. Optimize deterministic module/font readiness; after approval of output, run independent first-audio and visual preparation together with cancellation-safe reuse. Do not consolidate/remove safety gates or change detail/context/model to improve a timing number.
- [ ] Repeat controlled measurements; report local overhead and provider/safety/TTS variance separately. Reject changes that worsen correctness, duplicate quota use or shorten teaching. Checkpoint only measured improvements.

### Task 9: Deterministic launcher and compatible candidate packaging

**Files:** Modify Launch Canvas Atlas.cmd, root package.json, apps/desktop/package.json and package-lock.json only for current-build generation/consistent version metadata. Create scripts/write-current-build.mjs and resolve-current-build.ps1; add tests/unit/current-build-manifest.test.ts. Extend startup-lifecycle.test.ts and startup-activation.spec.ts; update UX-CONTRACT.md/README only for implemented behavior.

**Interfaces:** release/current-build.json contains `{ version: string; relativeExe: string; sha256: string }`. The writer verifies the packaged EXE and writes the manifest only after successful packaging. The resolver validates schema, expected project-relative release path, actual version and hash. Installed EXE remains first priority.

- [ ] Test installed-first, current manifest plus several older builds, missing/stale manifest, missing target, path escape, mismatched version/hash and spaces in paths.
- [ ] Run targeted launcher/lifecycle tests and confirm failure of the old historic-first fallback.
- [ ] Replace the hard-coded history list with the manifest resolver and an actionable missing-build message. Generate the candidate manifest only on successful packaging; never point at a partially built directory.
- [ ] Plan/apply the 0.8.0 version metadata consistently after all preceding tasks pass. Preserve application ID/profile/database and the 0.7.2 installer.
- [ ] Verify launch through the isolated candidate and the installed-first selection logic without replacing the user's running application. Review/checkpoint.

### Task 10: Complete regression and user-auditable candidate

**Files:** Extend tests/e2e/path-animation.spec.ts, playback-recovery.spec.ts, visual-models.spec.ts, learner-safety.spec.ts, clinical-biology.spec.ts and startup-activation.spec.ts. Add tests/e2e/animation-reliability.spec.ts. Create docs/teaching-animation-refinement-validation-2026-11-01.md with actual observed results only.

- [ ] Run `npm run typecheck`, `npm run lint`, and `npm test`; fix real regressions without deleting evidence-sensitive tests.
- [ ] Run `npm run build`; package a separate candidate only after those checks pass.
- [ ] Run targeted isolated packaged E2E cases: explicit moving output; mixed failed tool repair; final-boundary/long timing; paused preparation; mute/voice failure; replay/loop/speed with no model calls/progress writes; harmless/unsafe labels; exact experiment question state; old saves/learner edits; no-WebGL/reduced motion; Start/launcher.
- [ ] Compare fixed synthetic cases with real-provider teaching checks. A live sample uses only user-configured credentials and an agreed bounded number of new generation requests; record provider/model and limitations, never secrets or private passages. If not run, mark live quality unverified.
- [ ] Human teaching audit: new Earth-orbit, gravity, graph, mechanics, clinical-biology and history lessons. Check factual accuracy, meaningful motion, readable labels, substantive reasoning/examples, follow-up depth and child-safe behavior. A passing schema or word count alone is insufficient.
- [ ] Independent final review of safety, pause/cancellation, receipt/progress invariants, provider repair compatibility and storage/launcher behavior.
- [ ] Record actual test counts, stage timings, candidate version/hash/path, known limitations and rollback method. Present the candidate and a short reproducible learner checklist for the user's audit.
- [ ] Stop for the requested user audit. Do not publish, push or replace the installed version as an incidental side effect of preparing the candidate.

## Coverage of the original audit and six ideas

| Original problem / accepted improvement | Owning tasks |
|---|---|
| Static answer accepted for Animate | 1–2 |
| Failed animated sibling silently lost | 2 |
| Mute/voice unavailable halts motion | 3–4 |
| Impossible final/overlong timing | 3 |
| Pause ignored during preparation | 3 |
| Safe dynamic labels rejected | 5 |
| Browser voice cannot buffer synchronized simulation | 3–4, 8 |
| No independent animation replay/loop | 4 |
| Slow opaque preparation | 8 |
| Old packaged launcher fallback | 9 |
| Scripted tests miss generated motion | 1–2, 10 |
| Filled text emphasis ineffective | 6 |
| Reliable animation and bounded repair | 1–3 |
| Learner animation controls | 4 |
| Clearer progressive diagrams | 6 |
| Adjustable experiments tied to questions | 7 |
| Honest waiting/recovery without shallow answers | 8 |
| Precise safeguards and academic biology | 5, 10 |

## Scope and uncertainties for approval

This is a substantial coordinated update, not a one-line animation switch. No fixed delivery-time promise or speed percentage is justified before baseline measurements. Automatic silent lesson progression, unrestricted looping of experiments, new rendering libraries and cross-lesson personalization are excluded. The optional persisted exploration snapshot and first-frame safety review are explicit proposed design choices. They add storage/verification work and, on a derivation miss, at most one initial safety request.

Recommended implementation method: one primary implementer edits shared contracts in order, with independent playback/safety/provider reviews at the stated gates. This avoids concurrent changes to App/coordinator/protocol while keeping review independent.

Approval of this plan authorizes the implementation/testing stages described here. Planning alone does not authorize them.
