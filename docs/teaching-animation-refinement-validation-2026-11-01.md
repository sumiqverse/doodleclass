# Canvas Atlas 0.8.0 teaching and animation refinement

Date: 2026-11-01. Status: implemented and verified as a separate 0.8.0 candidate, ready for the requested user audit. Live teaching-quality checks and replacement of the installed app remain pending.

## Implemented behavior

| Area | Result |
|---|---|
| Animation requests | Explicit Animate actions and direct requests require meaningful visible motion. Static output, ineffective motion and inconclusive experiment samples receive bounded repair or actionable recovery. Accepted explanations remain substantive. |
| Playback | Checked cue schedules include a bounded visual tail. Pause also applies during preparation and restoration. Saved lessons retain their accepted baseline and genuinely heard chunks. |
| Exploration | Accepted declarative animations support silent play, pause, replay, 0.5×/1×/1.5×/2× speed, and opt-in looping for suitable closed paths. Exploration does not advance lesson coverage or fabricate speech receipts. Reduced motion uses the endpoint pose. |
| Diagrams | Filled-text emphasis, equation outlines, measured labels and stable fitting improve readability. Existing annotations and renderers are retained. |
| Experiments | Questions wait for complete accepted control actions. The backend captures the exact saved tick, controls and approved measurements; required observations and source evidence have reserved context space. |
| Safety | Initial frames require exact approval before display; subsequent numeric changes preserve wording, units and chemical identifiers. New prose remains subject to review. Clinical academic biology remains eligible; prohibited explicit content remains blocked. |
| Loading and recovery | Real preparation stages replace opaque waiting. Reviewed first audio and independent visual preparation can overlap; prefetch remains bounded. Provider errors distinguish quota, rate limits and service failures. No speculative generation, silent model switch or shorter-answer mode was added. |
| Distribution | The launcher keeps installed-app priority and otherwise verifies an exact current-build manifest. The 0.8.0 candidate is separate from installed 0.7.2. |

Existing Electron, React, TypeScript, SQLite, Zod, Konva, KaTeX, Three.js, JSXGraph, Matter.js, QuickJS, voice services and provider adapters are reused. No dependency upgrade was part of this update.

## Verification

Final source verification: type checking and ESLint passed; the complete Vitest run passed 1,087 tests with one optional skip across 109 passing files and one skipped file (66.72 seconds). This includes the subsequent launcher default-root regression. The production build and Windows packaging passed. A targeted native source-build check of both Gemini and Groq also passed, reproducing the previously failing teaching workflow successfully (2/2, 19.8 seconds).

The final native run passed all 20 cases in 4.5 minutes: 16 launch the packaged 0.8.0 EXE, and four use a native Electron fixture loading the renderer/preload bundle from that candidate's ASAR. They cover provider switching and materials, real diagram/PCM biology, silent exploration and reduced motion, pause/resume/replay, saved playback, voice settings, safety admission, real PDF notes/offline reopening, sandbox recovery, repeated startup, JSXGraph and Matter.js. Provider/classifier/TTS HTTP responses remain synthetic. Real 1280×720 and 1920×1080 animation-control captures were inspected.

Commands: npm run typecheck; npm run lint; npx vitest run --maxWorkers=2; npm run build; electron-builder --win nsis --config.directories.output=release/teaching-refinement; and the 12 selected Playwright spec files recorded in native-verified.log. Detailed execution logs are retained in .test-tmp/teaching-refinement, including full-tests-handoff.log, build-final.log, package-final.log and native-verified.log.

Meaningful failures were retained and resolved during validation:

- The first normal-exploration check assumed a closed loop must move upward from a sample taken mid-cycle. Pixel traces established actual movement. The assertion now checks displacement in either direction; normal and reduced-motion reruns passed.
- Native teaching exposed a real integration regression: the new checkpoint phases `narration` and `tail` were missing from Guardian's existing fixed app vocabulary. Real-Guardian tests reproduced the exact clarification failure. Only those schema-owned literals were added; unknown phases and new/prohibited prose remain rejected.

The final direct launcher check also exposed a Windows PowerShell default-parameter issue. Moving omitted project-root resolution into the script body fixed it; all 16 real PowerShell manifest cases passed. Both explicit and default invocations now select installed 0.7.2 first, or the verified 0.8.0 candidate when no installed app exists. This project-side script is not bundled in the installer and does not change the verified app bytes.

Independent reviews covered safety, request binding, cancellation, preserved narration, worker initialization, saved playback, control ordering and inherited-experiment recovery. Findings were reproduced and fixed before the final candidate.

## Candidate artifacts

Root: C:/Users/DoodleClass Author/Desktop/akki hacks/learner guide/living-canvas.

| Artifact | Version | Bytes | SHA-256 |
|---|---|---:|---|
| release/teaching-refinement/Canvas Atlas Setup 0.8.0.exe | 0.8.0 | 162775279 | c2bd01f697c96c2819b1579923d848d36a09700f248c3ff4f658a18d8adb072f |
| release/teaching-refinement/win-unpacked/Canvas Atlas.exe | 0.8.0 | 246819840 | 5f90f251025002f51265f91c883d424125ede23cde0e48d9618b9b222612d2ef |
| release/teaching-refinement/win-unpacked/resources/app.asar | 0.8.0 bundle | 214339654 | d48eaa72fc74ffdacea13a8ff4190648172d79931659ea67f42971ff0fddbe1f |

Packaging completed successfully. release/current-build.json was generated afterward and matches the candidate EXE's version, project-relative path and SHA-256. Installed baseline PE version was separately checked as 0.7.2.0. Hash evidence is retained in .test-tmp/teaching-refinement/candidate-artifacts.json. The installer was built but not run.

Graphify's final local AST graph contains 2,055 nodes and 5,714 edges, including the final metadata fix. No model extraction or new rendering dependency was used.

## Limits and pending audit

- Provider responses, safety replies and voice HTTP calls in automated native cases are synthetic. These checks exercise real Electron rendering, PCM playback, SQLite, PDF generation and the sandbox; they do not establish live model accuracy or teaching quality.
- No real provider credentials were read or copied. No live paid requests, automatic installation, Git push or release publication were performed.
- There is no controlled live before/after latency measurement. Preparation overlap is implemented and tested; no speed percentage or end-to-end speedup is claimed. Local diagnostics separate stages and exclude keys and lesson text.
- Motion detection is bounded. A slow/delayed experiment can remain inconclusive; the app offers recovery instead of asserting that it moves. Independent replay/loop is for declarative animations; experiment controls retain their existing runtime.
- Tests cannot guarantee that every generated diagram is legible, factually correct or age-appropriate. The human teaching audit below remains necessary. The existing safe 2D fallback is retained; hardware-specific GPU and real-microphone behavior require device testing.

## Learner audit

Open `release/teaching-refinement/Try Canvas Atlas 0.8.0.cmd`. It uses a separate `audit-profile` beside the candidate, leaving installed 0.7.2 and its lessons untouched. Connect the desired provider in Settings in that profile.

1. Teach an Earth orbit; choose Animate this. Check useful motion, explanation depth and readable labels.
2. Pause while preparation is pending. Mute, replay the animation, change speed and enable loop. Confirm lesson coverage does not advance from silent exploration.
3. Reopen the paused lesson; check that the diagram and genuinely heard position restore correctly.
4. In a supported graph or mechanics experiment, change a value and immediately ask about it. Check the answer uses the committed values and distinguishes illustrative models from checked quantities.
5. Ask a syllabus-level human-reproduction question. Check clinical teaching is available while sexualized/prohibited requests receive neutral guidance.
6. Check a gravity lesson, a history timeline, Generate notes, follow-up depth and supplied-material citations.

The original installed app remains at C:/Users/DoodleClass Author/AppData/Local/Programs/Canvas Atlas/Canvas Atlas.exe. Closing the audit candidate and opening the installed app returns to 0.7.2; no migration of its profile has been performed.
