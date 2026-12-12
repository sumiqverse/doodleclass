# Canvas Atlas 0.7.2 — restore detailed teaching

The user requested reverting the faster explanation mode because it reduced the detail they wanted, while keeping basic syllabus reproductive biology available.

Restored the previous 0.7.0 runtime from commit `cdc30ac` for the lesson coordinator, planning/provider flow, teacher context builder, renderer, audio/playback and safety admission. Removed the one-step-first delivery instruction, earlier speculative first-chunk synthesis, performance tracing/stage changes, index/history/context optimizations and comprehensive-task receipt shortcut. The prior detailed multi-step teaching and independent admission/content/output checks are restored.

Thirteen critical runtime files were first compared against the previous Git blobs, then the complete tracked production source was checked: **132 production files match the earlier version**, after line-ending normalization. The only production-source differences are the two biology-policy modules; version metadata is updated separately. Evidence: `.test-tmp/detailed-teaching-restore/restoration-proof.json`. Reverted work was archived locally under the ignored restoration directory. Application data, saved lessons, credentials, models and prior installers were preserved.

The only retained runtime correction is policy v2 in `intent-policy.ts` and `learner-safety.ts`: factual clinical school biology, including human reproduction, reproductive anatomy, gametes, fertilization and pregnancy, remains eligible for contextual review. Erotic content, sexual techniques, sexualized visuals and operational harm remain prohibited. No keyword-only academic ALLOW was added; generated output still requires review. Existing exact v2 approvals remain valid, while changed tasks receive independent request/content review.

The build uses version 0.7.2 so it can replace the installed 0.7.1 without losing the biology correction. It is rebuilt from the earlier teaching implementation rather than reinstalling the untouched 0.7.0 installer, which would also restore the overly broad biology restriction.

Full Vitest: **915 passed, one optional skipped**, across 96 files (95 passed/one optional skipped). TypeScript, ESLint and production build exited 0. The restored implementation passed four source-native clinical/intent cases: Gemini/Groq clinical diagrams and full PCM narration, contextual/explicit blocking and stale-request cancellation. These tests use synthetic provider HTTP replies, not real inference or proof of live model quality. Logs are under `.test-tmp/detailed-teaching-restore`.

The separate Windows installer built successfully under `release/detailed-teaching`. **All 11 targeted packaged checks passed**: nine teaching/clinical biology/voice/safety/offline-PDF cases in 1.1 minutes, plus real PCM-synchronized path playback and Start activation in 56.4 seconds. These checks validate the rebuilt previous implementation with the biology policy retained. Logs: `packaged-core.log` and `packaged-playback.log` in the ignored restoration directory. No production source changed after the build.

Installation completed with exit 0 at 2026-11-01T13:43:34Z. Installed EXE and ASAR hashes match the tested unpacked build, and the verified Start shortcut opened a visible Canvas Atlas window (PID 29172; handle 3148324). The application closed through its normal save/checkpoint handshake; no user process was forcibly stopped.

- Installer: `release/detailed-teaching/Canvas Atlas Setup 0.7.2.exe`
- Installer SHA-256: `3EFFCF91E360C705FEE3AC1436F687B4E5C40B164A1DDE21E6430DC0B6EA2A5C`
- Tested/installed EXE SHA-256: `97AC1D0B7B16DFAC841752BCCE04462F4AF9EB8546158FB78808CA4002A605B0`
- Tested/installed ASAR SHA-256: `376093E9D4406A6745A2C277A282110501C65E2E77BD5521E4D906E161D6FA1A`
- Installed EXE: `C:/Users/DoodleClass Author/AppData/Local/Programs/Canvas Atlas/Canvas Atlas.exe`
- Evidence: `.test-tmp/detailed-teaching-restore/installed-verification.json`

No Git push, release publication, live provider inference or real-key probing is part of this restoration.

Previously saved brief responses are preserved as existing lesson content. Start a new lesson or request a deeper explanation to generate fresh teaching under the restored instructions; replaying an old response does not regenerate it.
