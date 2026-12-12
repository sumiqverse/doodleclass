# Canvas Atlas teaching and animation reliability — approved design

Status: APPROVED FOR IMPLEMENTATION by the user on 2026-11-01. The 0.8.0 candidate is implemented and automated verification is complete. The installed app is preserved; live teaching-quality checks, the requested user audit, publication and replacement remain separate pending actions.

Date: 2026-11-01
Baseline: installed Canvas Atlas 0.7.2, with detailed teaching restored and the clinical academic-biology policy correction retained.

## Intent

Make the existing personal tutor dependable and easier to explore. An explicit animation request should produce meaningful motion or an honest, recoverable explanation of the failure. Learners should be able to control accepted demonstrations, read clear diagrams, adjust supported experiments, and ask about the state they actually see. Preserve substantive explanations, source-grounded teaching, local saves, and child-safety screening.

This is one integrated update, implemented in dependency order. The user reviews this design and its implementation plan before application code is changed. A tested candidate is provided for the user's audit; publication and replacement of the installed application are separate actions.

## What the audit establishes

The animation engine was not removed. The latest inspected saved request contains a 10.5-second closed path and a completed playback record; identical initial/final positions can conceal the fact that an orbit has finished. That record does not prove what the learner visibly experienced.

Confirmed failure paths:
- Explicit requests for animation can pass with entirely static output.
- A valid static tool call can hide a rejected animated sibling, ending the request without repair or a visible partial failure.
- Animation advancement depends on narration; mute or unavailable voice can stop movement.
- Accepted cue timings can outlast narration or begin at the final boundary and never complete.
- Pause during asynchronous visual preparation can be overwritten when preparation resolves.
- Safe numeric simulation labels can fail approval derivation and reset the experiment.
- The browser speech fallback cannot provide the buffered audio needed by synchronized simulations.
- Completed canvas animation does not offer an independent replay/loop workflow.
- Full-response buffering and sequential checks contribute to loading latency.
- The project launcher can choose an old packaged version when the installed app is absent.
- Scripted movement tests do not establish that real model responses consistently produce useful motion.

Additional rendering finding: filled text does not reliably receive visible highlight emphasis because its fill overrides the changed stroke.

## Approaches

1. Repair the existing teaching pipeline and extend its current scene/runtime contracts. Add an independent visual-exploration controller, small controls, precise validation and recovery. This preserves accepted content and current renderers while concentrating changes at their existing boundaries.
2. Replace the renderer or use a separate animation-generation service. This could broaden future visual capabilities but adds provider, migration, persistence and safety complexity before addressing the failures above.

Approved approach: 1. The user approved this design and its implementation plan on 2026-11-01. The candidate extends the existing renderer without adding a rendering dependency or migrating the renderer. Actual verification and pending human audit are recorded in the validation report.

## Requirements and fixed scope

### 1. Meaningful animation and bounded repair

The Animate action carries explicit intent through the desktop bridge. The backend also recognizes unambiguous direct animation requests in typed text; negative, quoted or general questions about animation must not be misclassified. This flag is a visual requirement, never permission to bypass safety.

Assess the whole candidate response. A static introduction followed by a valid moving demonstration is acceptable. For experiments, the backend produces motion evidence in a separate discarded preflight run bound to the exact artifact digest, initial controls, request key and run. Sample at most 30 fixed simulation ticks within the existing watchdog deadline; apply only actual planned experiment cues. Evidence is changing, static or inconclusive: failure to observe change within the 0.5-second window, a delayed cue or an exhausted sampling/watchdog budget is inconclusive, never proof that the experiment is static. Use bounded repair toward a verifiable declarative demonstration or clear recovery for inconclusive motion. An unrelated manual control variation or stale same-ID artifact cannot qualify the requested animation. Keep the approved initial frame for real playback, never the preflight's advanced state. A visible nonzero path, nonconstant meaningful tween, or preflight-validated changing experiment can qualify. Closed paths count when intermediate positions differ. Camera movement, highlights and visibility changes alone do not satisfy an explicit request for moving subject matter.

Retain successful candidate steps while repairing only failed or missing animation. Keep the existing maximum of two accepted queued beats and at most two additional generation requests per user action. If two valid static steps already fill the batch, request animation augmentation of the final step using the existing teaching tool: preserve its narration, chunk IDs/text, concept, source references and next action exactly, and change only the validated visual/experiment material. Do not drop either explanation or add a third beat. Reject a repair that changes substantive narration; on exhaustion retain both explanations and report the missing animation. Deduplicate accepted calls/content. Authentication, quota, rate-limit, safety and cancellation failures do not trigger automatic generation retries.

If repair is exhausted, retain any valid explanation and show “The explanation is ready, but the animation could not be prepared.” Offer an explicit Retry animation action bound to the current session, provider scope and unchanged lesson. Do not replay or duplicate the successful explanation.

### 2. Narrated playback, timing and pause

Narrated teaching retains genuine audio-driven chunk acknowledgements. Use one shared, deterministic visual scheduler for narration and exploration. Resolve cue times against actual known chunk durations; estimates remain clearly identified until real durations arrive.

Support a bounded visual-completion tail after the last spoken chunk when a valid cue still needs time. The tail is at most 60,000 ms, matching the current maximum duration of a single cue; it must remain pausable and show “Finishing animation…”. Do not shorten narration, accelerate a scientific demonstration silently, or falsely mark an unfinished cue complete. Reject no-op and structurally invalid new motion; handle older accepted timings through the same scheduler.

Keep the current speech-rate preference separate from exploration speed. Pause during preparation, audio, a visual tail, or simulation work must remain authoritative. Reopening a lesson or returning from a follow-up during a visual tail must restore its unfinished motion without replaying genuinely heard chunks or issuing a premature completion receipt. Session changes, new questions, edits, safety stops, provider/voice changes and window close invalidate stale callbacks.

For voices without a precise buffered-audio clock, support ordinary narration using truthful estimated boundaries. If a synchronized simulation requires capabilities the selected voice lacks, show a specific choice to use a supported voice or enter visual exploration. Do not silently switch voice/provider or throw an unexplained simulation error.

### 3. Visual exploration

Add a separate controller using accepted immutable content, its accepted baseline and the same visual scheduler. Controls: Play/Pause animation, Replay animation, visual speed presets 0.5× / 1× / 1.5× / 2×, and opt-in Loop for demonstrably cyclic declarative motion. Narrated Replay remains a separate existing action.

Visual replay and looping make zero teaching-model or TTS requests. Do not repeat state-changing experiment inputs as a loop. Existing simulation Run/Reset controls own experiments. Stop or pause all exploration clocks when hidden, navigating, editing, asking a question or resuming teaching. Honour reduced motion and show explanatory endpoint poses without automatic looping.

Mute pauses narrated progress and permits clearly labelled silent visual exploration from the current visual position for declarative-only scenes. Voice failure offers the same option. For an active or inherited simulation, pause and settle first, then transfer ownership explicitly to the existing experiment Run/Reset/input controller; do not run simulationTargetTick or experiment cues through a second local clock. Silent simulation exploration starts only through its Run action. If its tick or controls change, Resume uses the exact-state follow-up flow rather than playing old narration against altered state; preserve the genuine narrated checkpoint as the branch return. Without experiment changes, explicit narrated Resume restores the genuine checkpoint.

Visual exploration cannot call heard-progress, presentation-completion or automatic-continuation APIs. Silent animation is not evidence of hearing or mastering a lesson. Automatic text-only course progression is outside this update.

Persist a separate, optional exploration snapshot and preferences; reopen paused with looping inactive. It must not replace a narrated checkpoint, overwrite learner annotations, or alter the accepted teacher baseline.

### 4. Readable, progressive diagrams

Retain the existing visual design, footer ownership, Konva/Rough.js canvas, KaTeX equations and Three.js fallback. Improve readable labels, visible text/equation emphasis, fit bounds including motion endpoints, and meaningful progressive reveals. Keep stable reference labels and distinguish quantities through consistent colour plus labels/shape, not colour alone.

Do not refit the camera every animation frame or automatically rearrange learner edits. Check gross clipping, extreme scene spread, illegible generated labels and ineffective motion before presentation; issue bounded corrective diagnostics when repair is needed. Long or dense content should use progressive focus rather than shrinking everything beyond readability. Keep the original explanation content and source references intact.

Use current math/physics trusted models for suitable subjects and declarative motion for processes, timelines and similar explanations. Do not force a physics simulation onto every topic.

### 5. Experiments grounded in the actual current state

Reuse current trusted maths/mechanics models, generated isolated simulations, controls, graph dragging, Run and Reset. The experiment should expose a meaningful variable with its allowed range, units and simplifying assumptions.

Before an experiment question: pause, settle pending input, save the exact checkpoint, and have the backend capture approved measurements for that artifact/tick/controls. The model receives a bounded observation, not an unverified renderer claim or all guest state/source code. A measurement is included only when it corresponds to that exact checkpoint. Missing/nonfinite measurements are omitted and disclosed; illustrative results are not represented as validated physics.

Carry the current observation into normal follow-up context with selected object IDs, through both the teacher implementation and its injected coordinator interface. Reserve space for this required observation and source grounding before optional history: at most 32 measurements, existing bounded controls and a 24 KiB observation inside the existing 64 KiB context budget. If required evidence cannot fit, disclose that instead of silently omitting the experiment state or inventing citations. Do not insert “short explanation” when the learner requested detail. Preserve branch return, source grounding and depth preferences. Save/reopen restores the committed experiment; the teacher does not regenerate it automatically.

Initial acceptance examples use existing capabilities: a variable-driven graph/vector construction, and a mechanics demonstration with adjustable gravity or initial velocity. Orbits and biological processes may remain accurate illustrative path diagrams where the existing trusted engine does not model the relevant physics.

### 6. Precise safety

Retain contextual admission, saved-content checks, generated-output review, sandbox limits, frame validation, exact approval binding and the current academic-biology policy. Factual age-appropriate reproduction, puberty and labelled anatomy remain eligible; sexualized/explicit content and other prohibited material remain blocked.

Fix numeric-label failures without loosening generic text derivation. First attempt existing deterministic approval derivation. If a first preflight frame introduces harmless rendered text that cannot derive from the reviewed program, inspect that entire frame through the existing safety service before publication. Cache/reuse that exact approved preflight frame for actual initialization.

Bind the approval to the exact artifact digest, policy, provider identity and active request. Before generic approval derivation, a simulation-specific continuation guard compares displayed text/labels and string measurements against the exact approved preceding frame. Permit only finite numeric-slot substitutions with identical surrounding wording and units; recognise numeric tokens, not digits embedded in chemical names/identifiers. New text-bearing entities, new prose, changed units and unsafe substitutions stop publication and require explicit recovery/review. Generic approval derivation remains unchanged and is an additional check, not the authority for the numeric-only rule. No per-frame model requests, source-literal harvesting, bag-of-words approval, numeric-template free pass, or universal academic exemption.

At most one extra first-frame review per new exact run is allowed; a change needing another review requires an explicit recovery action. If review is unavailable or fails, pause the experiment and retain the last approved scene.

### 7. Honest loading feedback and measured optimization

Show actual stages: Checking request, Finding relevant material, Preparing explanation, Checking answer, Preparing animation, Repairing animation, Preparing narration, Finishing animation. Emit each only when the operation really begins. Do not expose unreviewed model text, invented percentages or unsupported completion estimates.

Provide stable recoverable errors for missing motion, invalid visuals, voice unavailable, provider/model unavailable, rate limits and safety-review unavailability. Preserve Retry-After where supplied. Never report every rate limit as exhausted account quota.

Record bounded local monotonic stage durations, call/repair counts and outcome. Do not log API keys, prompts, learner passages or raw output. Compare the same provider/model and representative prompts; report provider variance separately.

Optimize safe deterministic work first: load existing renderer modules/fonts while an approved lesson screen is open; after output approval, prepare first-chunk narration and visuals concurrently when independent; preserve the one-next-chunk prefetch limit. No speculative model requests or speech from unreviewed content. Keep all current admission/content/output screening. Do not reintroduce the reverted one-step-first prompt, shorten context blindly, change the selected model or reduce answer depth.

### 8. Launcher and release

Keep the installed executable as the first launch target. Replace the historical release-directory list with one explicit current-build manifest generated only after successful packaging. Validate that the manifest target/version exists within this project's release directory; fail clearly rather than launching an arbitrary old executable.

Preserve existing local lessons, credentials, selected providers/models, voice preferences and PDFs. Candidate output goes to release/teaching-refinement and uses version 0.8.0, proposed for this feature update. Keep the 0.7.2 installer available for rollback. No Git history rewrite, automatic push, release publication, dependency upgrade or unrelated feature work.

## Acceptance and user audit

- An explicit request moves the subject, including intermediate positions of a closed orbit; static output and failed sibling calls cannot silently count as successful animation.
- Mute, speech failure, pause during preparation, final-boundary cues and long valid durations have predictable visible recovery.
- Silent replay/loop has no provider/TTS calls, no duplicate narration, no progress/coverage writes and no automatic roadmap advancement.
- Numerical labels animate safely; unsafe/new text never appears before approval; academic-biology fixtures continue to pass.
- Diagram labels/emphasis remain legible at 1280×720 and 1920×1080, with a retained 2D fallback and keyboard-accessible controls.
- Changing an experiment and immediately asking why uses the final committed values and tick. Save/reopen preserves them.
- Detailed teaching is checked on new lessons and deeper follow-ups, with worked reasoning/examples where appropriate. Old stored brief answers are not overwritten.
- Every observed failure and each major edge case has a regression test. A small real-provider sample is separate from mocked tests and requires the user's configured credentials and agreement to the bounded quota use.
- Provide a candidate, evidence report and known limitations for the user's audit. Do not claim universal correctness, child safety or live teaching quality from fixture tests alone.

## Deferred

Cross-lesson learner profiling, new cloud storage, new attachment formats, voice cloning, a new AI provider, renderer migration, full automatic silent/read completion, generalized cinematic video generation, automatic scientifically accurate simulations for every topic, and a broad visual redesign.
