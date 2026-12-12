# Canvas Atlas 0.8.3 — Start Teaching hotfix

Installed and verified on 10 November 2026.

## Cause and repair

Normal teaching requests were unnecessarily split into passage reviews. The real safety model approved the cells lesson but returned incorrect verbatim text offsets; strict validation then rejected the approval as unavailable.

The backend now reviews the entire canonical evaluation in one call when it fits the existing 128 KiB UTF-8 budget. It retains the complete original request, context, instructions, tools and proposed output. Larger evaluations retain strict staged evidence and aggregate review. No guardrail, model, teaching depth or content limit was removed.

Temporary safety-service failures now offer **Retry teaching** through the normal guarded start path. Stale, blocked or ambiguous requests cannot reuse the action.

## Verification

- Full suite: **1,322 passed**, one optional skip; typecheck, lint and build passed.
- All **13 selected packaged desktop cases** passed across the cohort and a focused startup rerun. The first startup run restored the window visibly but Windows withheld focus; the unchanged check passed alone.
- All **296 compiled output files** match the package. Dependency versions are unchanged.
- Real-model validation of the original cells lesson produced an accepted explanation, eight visual entities, twelve cues and real ElevenLabs PCM playback in an isolated profile. This verified the first teaching step, not completion of the entire course.

## Chosen library and saved connections

The user chose the normal Windows library: **16 existing lessons** at %APPDATA%/living-canvas. Installation preserved every original session snapshot, history/playback count, voice setting, connection file and all 393 material/note/voice files.

The other **35-lesson library** remains separate and has an independently verified backup:

C:/Users/DoodleClass Author/Desktop/Canvas Atlas Backups/2026-11-10-preserved-35-lessons

Its consistent SQLite snapshot passes quick_check, and 876 copied non-database files match the source hashes. No libraries were merged.

The installed app restored the 16-lesson library and verified live ChatGPT model access plus the saved **Lily - Velvety Actress** selection in the ElevenLabs account. No sign-in or API-key entry was required.

Installer: release/repairs-0.8.3/Canvas Atlas Setup 0.8.3.exe.

Machine-readable evidence: release/repairs-0.8.3/verification.json. Logs and pre-install snapshots remain under .test-tmp/teaching-hotfix-2026-11-10.
