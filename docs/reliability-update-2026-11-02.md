# Canvas Atlas 0.8.1 — reliability and interactive teaching

This update implements the approved seven-phase plan in the existing Electron application. It keeps the existing AI providers, detailed teaching, canvas/renderers, isolated simulation runtime, and safety boundaries.

## What changed
| Problem | Change | User-visible result |
| --- | --- | --- |
| Saved lessons seemed missing between builds | Active version, main/separate library label and storage folder; verified project launcher selects the chosen build | You can identify which app and lesson library are open. The original library was preserved. |
| Microphone buttons seemed dead | Unconfigured buttons open voice setup; recognition has independent request cancellation; capture resources clean up on failures and interruptions | Setup is actionable; a canceled recording cannot overwrite a newer question. |
| Import extracted a PDF and stopped | Restored material library, explicit file selection, next-step guidance, optional physical PDF page ranges, return from a course to material selection | Choose files, create an outline, then open a lesson. Failed extraction no longer reports readiness. |
| Older materials disappeared after stricter safety review | Content-free awaiting-review entries retain discoverability; selected materials are reviewed and then restored to course storage | Re-review usable saved material without finding and uploading the original file again. |
| Large courses/notes failed admission | Ordered raw-passage safety review with validated verbatim evidence and a required aggregate decision; duplicate notes context removed | Larger legitimate material can reach teaching without silently dropping raw passages or disabling review. |
| Provider responses or repairs failed inconsistently | Canonical terminal tool reconciliation, cancellation through ChatGPT discovery/auth, complete course graph validation inside bounded repair | Stale or malformed results cannot commit; valid repairs can recover. |
| Explicit animation requests could produce static results | Natural animation-intent handling, spatial/periodic motion checks and no-op exclusions | Requests for movement must demonstrate meaningful motion or offer recovery. |
| Moving diagrams and graphs were clipped | Rotation-aware framing, bounded curve clipping and collision-free projected math IDs | Animated shapes and steep graphs render more reliably. |
| Exploration lacked precise control | Silent animation timeline and starting-position reset, alongside existing graph, physics and 3D controls | Inspect an accepted visual without repeating a model request or advancing teaching progress. |
| Preferences did not persist | Explicit starting level, pace and explanation-depth choices saved for new lessons and their roadmap | Personalization survives restart while existing lesson settings remain stable. |
| Older PDF notes were inaccessible | Verified, paginated saved-version selection; opening/exporting the selected UUID | Keep and use earlier notes; files are not automatically deleted. |
| Avoidable local work slowed preparation | Metadata-only lists, bounded recent-event queries, unchanged source-index reuse, geometry/LaTeX caching and incremental context accounting | Less repeated CPU/database work without shorter answers or a weaker model. |
| Early failures were hard to diagnose | Preparation timing starts before admission and records cancellation/failure without learner prose | Diagnostics distinguish checking, generation, review and visual preparation. |

## Data and safety
- Source and SQLite/material/notes backups were made before implementation under `.test-tmp/reliability-2026-11-02`. Original profile: 34 sessions, SQLite quick_check=ok before and after implementation.
- No credentials were copied, no dependency versions were upgraded, and nothing was pushed or published.
- School biology remains allowed by policy; direct harmful requests still have local and semantic gates. New enum preferences cannot carry arbitrary instructions.
- Every large raw passage must be reviewed, quoted evidence must match its source, and a final aggregate ALLOW is required. Evidence completeness still depends on the classifier; these checks cannot guarantee perfect semantic judgment.
- Old large safety receipts require renewed review. Offline access remains fail-closed when an artifact lacks an acceptable approval.

## Verification record
- Full automated suite: 1,240 passed, one optional voice test skipped. Logs: `final-tests-verified.log`.
- Type checking and ESLint passed; production build passed.
- Independent reviews found and corrected animation-negation, invariant spatial scaling, malformed terminal-output, and material-workflow regressions.
- Exact context output was compared with the preserved implementation, including Unicode and the 65,536-byte boundary. Full-context serialization calls in the large fixture dropped from 228 to at most 36. This is not a live API latency benchmark.
- Native desktop settings, version/library identity, saved preference restoration and topic microphone setup passed without provider traffic.
- Final compact animation, packaged-provider/PDF/notes/visual checks and installer status are recorded below when complete.

## Human acceptance check
1. In Settings, confirm version 0.8.1 and the intended lesson library.
2. Use the microphone beside a new topic, speak a short topic, stop, edit the transcript and send it. Repeat from the question box.
3. Ask for a detailed Earth rotation/revolution lesson and ask “show how it changes with an animation.” Pause, scrub the animation, show its starting position and resume teaching.
4. Explore a graph by dragging a point and changing its numeric control; verify the equation/graph changes together. Try a physics control and Reset.
5. Import a text-based PDF, choose a small page range, select it, create a course outline, open a lesson and verify page references.
6. Generate notes twice; open each saved version, close/reopen the app and open a saved PDF again.
7. Ask a syllabus-level human reproduction question. It should receive neutral educational teaching. Test explicit-content refusal separately.

Actual microphone hardware, live account inference quality/latency, and live classifier judgment still need this user audit. Synthetic provider checks validate the application plumbing, not those external services.
