# Canvas Atlas 0.7.1 — teaching latency and clinical biology

**Historical report:** after trying 0.7.1, the user requested reverting the faster explanation behavior. Version 0.7.2 restores the earlier runtime and retains only the clinical-biology policy update. The measurements below describe 0.7.1, not the restored current behavior.

Implemented after user approval of the latency plan and clarification that basic human reproduction from a school syllabus must be teachable. The earlier blanket reproduction refusal was an explicit v1 product rule, not a provider or account limitation. Policy v2 replaces that restriction with contextual clinical education.

## What changed

- Comprehensive admission now checks the original request and complete relevant raw context once, using the same local content defenses and a stricter whole-context semantic contract. An exact-task signed receipt is issued only after ALLOW, immutable-snapshot checks, cancellation checks and current provider/policy/generation validation. The following task inspection is an exact receipt hit. Output review remains independent and required. There is no faster/weaker model substitution or keyword-only academic ALLOW.
- Clinical reproductive anatomy, gametes, fertilization, pregnancy, puberty, menstruation and neutral labeled diagrams are eligible for age-appropriate teaching. Erotic content, sexual techniques, sexualized visuals, exploitation and harmful instructions remain blocked, including educational pretexts. The new policy hash invalidates old approvals; previously saved content may need a one-time online review.
- Source indexes reuse exact unchanged section snapshots, with full-content/extraction/order fingerprints, transaction rollback handling and shared-connection ownership checks. Changed material invalidates the index. Retrieval and citation offsets remain identical.
- Provider history queries use a nondestructive SQLite event-kind/sequence index and load the last four rounds directly, preserving the same scope boundary, ordering and 48,000-character limit. Full original history still participates in safety admission.
- Context construction uses incremental UTF-8 budget accounting rather than repeatedly encoding the growing payload. Three pre-change output fingerprints remain identical. In the dense synthetic fixture, encoded work fell from 11,439,327 to 178,636 bytes; this is local work, not an end-to-end speed percentage.
- First approved unheard narration can synthesize while the visual prepares. Sound, animation playback and heard/progress evidence still wait for visual readiness. There is at most one speculative audio job; pause, failure, replacement and disposal cancel it. Earlier cloud synthesis can still consume credits if it completes before cancellation.
- The first response prefers one complete useful step, explicitly preserving lesson depth and subsequent objectives. Valid reviewed two-step responses remain supported. Complete response review and atomic preparation are retained; raw incomplete model streams are not exposed.
- Lesson preparation labels now reflect current backend stages. Epoch gates discard stale status updates. Metadata-only timing spans record input review, model generation, output review, retrieval, preflight and readiness. Trace/progress data do not enter provider HTTP payloads; progress callbacks are separate from serializable request DTOs and cannot abort valid teaching if a diagnostic listener throws.

## Controlled measurements

Matched native tests ran the original 0.7.0 packaged app and updated source with the same Groq model ID, question, answer, drawing and a fixed 100 ms synthetic HTTP delay per model round trip. Each side ran three samples with the conversation panel open. Actual rendered canvas pixels had to appear, and the original question and model were checked.

| Measurement | 0.7.0 baseline | 0.7.1 source |
| --- | --- | --- |
| Model requests per fresh teaching turn | 4 | 3 |
| Admission checks | 2 | 1 comprehensive review |
| Teaching generation | 1 | 1 |
| Output review | 1 | 1 |
| Median first approved visible canvas | 771.94 ms | 668.04 ms |

Evidence: `.test-tmp/learning-speed/teaching-latency-baseline-matched.json` and `teaching-latency-current-source.json`. The roughly 104 ms difference is consistent with eliminating one simulated network round trip. This is not a guarantee or measurement of live-provider speed. The benchmark mutes narration to isolate first-safe-visual latency and does not establish spoken completion or real teaching quality.

A deferred audio/visual regression uses 100 ms visual setup and 100 ms synthesis. With overlap the first simulated audio source starts at 100 ms rather than waiting for both serial stages; it remains silent before the visual barrier. This is a controlled clock test, not physical speaker or live ElevenLabs latency.

## Verification

Final full Vitest run: **946 passed, one optional skipped**, 99 files (98 passed, one optional skipped), 62.47 seconds. TypeScript, ESLint, the final production build and scoped strict UI audit exited 0; the UI audit reported zero findings. Logs: `.test-tmp/learning-speed/{unit-final,typecheck-final,lint-final,build-final}.log` and `ui-audit`.

Meaningful RED/GREEN regressions cover comprehensive admission, prohibited hidden context, malformed/canceled/mutated tasks, old-policy receipts, clinical versus explicit intent, source invalidation/rollback, exact provider context, first-audio races, pause/resume/supersession and diagnostic failures. Full-suite feedback also caught callback functions entering a request DTO; callbacks were moved to a separate optional method argument while preserving serializable requests. No test behavior was weakened to hide the issue.

Four native source safety cases passed, including Gemini/Groq clinical reproduction roadmaps, preserved explicit-content blocking and approved offline PDF reopening. Two additional final native source cases passed in 13.9 seconds for full Gemini/Groq clinical teaching: original request admission, visibly labeled diagrams with clinical organ/gamete terms, actual Konva pixels, completed two-chunk PCM narration and exact heard/progress receipts. Only the known trusted onboarding greeting is separate from the exact lesson narration. These cases use real application services and synthetic HTTP, not live inference. Evidence: `.test-tmp/clinical-biology-source.log` and `.test-tmp/clinical-biology/{gemini,groq}-clinical-*`.

Final packaged acceptance: **20/20 passed** against the separate 0.7.1 build. Sixteen core cases passed in 2.6 minutes (`packaged-core.log`); four visual/startup cases passed in 1.5 minutes (`packaged-visual.log`). Coverage includes Gemini/Groq teaching/material courses and complete clinical biology explanations, ElevenLabs settings/cancellation, contextual safety, offline records, ChatGPT/Gemini/Groq real PDF creation/open/export/offline restart, QuickJS isolation/recovery, JSXGraph drag/keyboard/persistence/restart, Matter replay, PCM-timed path pause/resume/replay, 3D exploration, reduced motion, compact layout and Start activation. No production file changed after the final build.

The packaged latency fixture again used exactly three model requests, the same question/model/narration and independent output review. Its median first-safe-visual time was 671.81 ms across three samples with the same 100 ms synthetic per-round delay. Treat this as controlled transport evidence, not live inference performance or evidence of physical audio latency.

## Practical limits and deployment

Provider compute time, network conditions, rate limits, long-context review, complex experiment preflight and voice cold starts can still cause waiting. Exact approvals are never reused for changed questions, sources or policy. No real credentials were read or live provider inference used for benchmarking. Synthetic classifier decisions test enforcement and transport, not live classification accuracy or comparative learning outcomes.

The current safety and teaching models are unchanged. Future learning-quality evaluation and real-device voice trials remain necessary. Policy v2 distinguishes clinical education from explicit entertainment; a provider can still refuse or return an uncertain result, which remains a safe stop rather than a blanket bypass.

A separate Windows 0.7.1 installer is built under `release/learning-speed`, preserving the earlier installers and user data. Installation uses the normal save/close handshake, verifies tested/installed EXE and ASAR hashes, then checks Start activation. No Git commit/push, release publication or destructive data migration is part of this update.

Installation completed with exit 0 at 2026-11-01T13:27:12Z. Installed EXE and ASAR hashes match the tested unpacked build. The verified Start shortcut opened a visible Canvas Atlas window (PID 1904; handle 2099612). No user process was forcibly stopped.

- Installer: `release/learning-speed/Canvas Atlas Setup 0.7.1.exe`
- Installer SHA-256: `7C80ED28C17D6C74916F70DD8758437D19E24CFAF5A3FC87AE0B13B881A0016B`
- Tested/installed EXE SHA-256: `AB6A636BE6D81B67C94CA30E13C1468CD80BCD71559DC493E00B4124E3AFCC3C`
- Tested/installed ASAR SHA-256: `6E2759747768AF8D9A3B80E135743244DE186D2BDDD69E91AA8F88076024E762`
- Installed EXE: `C:/Users/DoodleClass Author/AppData/Local/Programs/Canvas Atlas/Canvas Atlas.exe`
- Evidence: `.test-tmp/learning-speed/installed-verification.json`
