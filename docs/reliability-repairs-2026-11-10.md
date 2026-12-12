# Canvas Atlas 0.8.2 — repair candidate

The approved repairs are implemented. After explicit user approval, **0.8.2 was installed on 2026-11-10** at the original installation location. The main library retains all 34 original lesson snapshots; the emergency 0.7.2 backup remains intact.

Existing detailed teaching settings, selected models and safety rules are retained. This update removes duplicate preparation work; it does not introduce a shorter-answer mode or replace the existing graphics engines.

## Repairs and practical effect

| Problem | Repair and effect |
| --- | --- |
| Mixed requests could miss animation enforcement | “Teach Earth’s orbit and animate it” requires meaningful movement. Quoted/informational references and explicit negation remain distinct. |
| Camera cues defeated manual controls | Zoom, Fit, Pan and note placement use the camera actually displayed. Resume/Replay restores the accepted teaching framing. |
| Rapid experiment input lost later values | Latest values are coalesced with lesson, experiment, request and connection cancellation guards. Questions wait for committed controls. |
| Full task safety review was duplicated | Joint intent/content admission reviews the complete original task once. Review reuse binds exact content, policy, provider and context; answer review retains the original task. Changed content is reviewed again. |
| Quota/cancellation failures wasted work | Known review capacity is reserved before generation, required review batches are preflighted, and stale requests cannot cancel replacement work. |
| Older notes disappeared during generation | Pending history pages, new versions, pagination and stale-response protection are coordinated. |
| Document publication could be partial | File promotion and SQLite publication use recoverable journals and a durable transaction marker. Initial journal writes use sync and atomic rename. |
| Course access changed after lesson deletion | Deterministic link removal retains appropriate course approval. Database changes are transactional, and cleanup failures retain the lesson. |
| Legacy notes had no safe recovery | Rebuild saved notes creates a distinct offline record from approved studied content. Unverifiable original JSON/PDF files are retained. |
| A compact fallback diagram ran beneath controls | At desktop widths of 761–1100px, notes share the playback row, recovering 42px without smaller labels or a smaller canvas. |
| Hardware trials could use the primary profile | Microphone tests always use disposable data and treat unexpected capture errors as failures. |

The existing Konva canvas, JSXGraph, Matter.js and Three.js capabilities remain in place. This is a repair release, with no graphics-engine migration or dependency-version upgrade.

## Installed app and optional separate review

Open Canvas Atlas from the Start menu to use installed 0.8.2 with the original main library. Live checks confirmed saved ChatGPT model access and a real ElevenLabs preview with Lily - Velvety Actress, without entering credentials or signing in again. ChatGPT renewed its saved session automatically.

For an optional isolated review, run **release/repairs-0.8.2/Try Canvas Atlas 0.8.2.cmd** from this checkout. Keep its adjacent PowerShell launcher, manifest, win-unpacked folder and review-profile together.

The launcher checks the executable’s 0.8.2 version and SHA-256 before opening a **separate lesson library**. That library contains a verified copy of all 34 saved sessions, materials, notes and installed voice models. It has not been opened by automated tests.

In Settings, confirm **Canvas Atlas 0.8.2** and **Separate lesson library**. Changes made during review stay in that copy. Older unverified lessons may need an online safety review; unverifiable legacy exports require Rebuild saved notes. Original files remain preserved.

The Start-menu shortcut now opens installed 0.8.2. The project’s normal launcher selects the verified 0.8.2 build and its default main library; the dedicated review launcher remains available for a separate library.

The installer is **release/repairs-0.8.2/Canvas Atlas Setup 0.8.2.exe**. It completed successfully after user approval. Installation and live preservation evidence are recorded in **release/repairs-0.8.2/installation.json**. The existing database remains schema 2.

## Verification

| Check | Result |
| --- | --- |
| Full automated suite | 1,311 passed; one optional test skipped |
| Renderer follow-up after compact-layout repair | 157 passed; overlaps the full suite |
| Standard native desktop coverage | All 31 cases passed across initial and focused reruns; three opt-in trials excluded from that baseline |
| Final graphics regression run | Five passed: normal/reduced motion, actual camera pixels, real WebGL/context loss, forced 2D fallback |
| Actual packaged executable | All 18 selected checks passed in one run |
| TypeScript, lint, production build, Windows packaging | Passed |
| Packaged output integrity | All 296 build-output files match the tested output; dependency versions unchanged |
| Review launcher | Version/hash/profile resolution passed without launching the private library |

The packaged checks cover Gemini/Groq key selection, the complete PDF-to-course-to-teaching/source/restart flow, clinical school biology, contextual safety refusals and cancellation, ElevenLabs playback, notes PDFs for all three providers, offline reopening, simulation isolation, microphone capture and startup activation.

Actual microphone capture opened and released its tracks. Offline Kokoro generated real PCM, Whisper recognized “Today, I would like to learn about gravitation,” and cancellation completed in 67ms in this trial. The disconnected voice phase made zero network requests.

Provider/classifier responses in the release automation are synthetic. Subsequent installed-app checks verified actual saved ChatGPT model access and actual ElevenLabs account access/PCM preview. Teaching quality, real classifier judgment and dictation accuracy for the learner’s own voice remain human acceptance checks.

## Data preservation

The emergency backup at **C:/Users/DoodleClass Author/Desktop/Canvas Atlas Backups/2026-11-10-installed-v0.7.2-2f6728** retains the complete 0.7.2 runtime and profile.

Before installation, read-only verification confirmed all 1,016 backup files, all 894 captured primary-profile files, and all 890 review-profile files matched their recorded hashes. After installation and live checks, all 34 original lesson snapshots, history/playback counts, voice settings, saved API/safety keys, eight material files, 20 note files and 763 voice-model files remain unchanged. The ChatGPT encrypted record changed only through successful automatic token renewal. The database passes quick_check. Copied review records contain no primary-profile path references.

A 400-file source-before snapshot preserves the inherited working tree. No reset, history rewrite, push or publication was performed. Logs and integrity proofs remain under .test-tmp/repairs-2026-11-10.

## Remaining human acceptance

1. Dictate a new topic, inspect/edit its text, then create a lesson. Test a spoken question and cancellation.
2. Ask: “Teach Earth’s rotation and revolution in detail. Animate both so I can compare them.” Pause, zoom, pan, Fit, add a note, replay and resume.
3. Change experiment controls rapidly, then ask about the final values. Reopen the saved experiment.
4. Upload a readable PDF, select pages, create an outline, open a lesson, start teaching, inspect its source and reopen after restart.
5. Generate two notes PDFs and select each saved version. Rebuild unavailable legacy notes while retaining originals.
6. Check neutral syllabus biology and explicit-content refusal separately using the real selected provider.

Installation is complete following explicit approval. These remaining checks assess the learning experience; no reconnect was needed to restore ChatGPT or ElevenLabs.
