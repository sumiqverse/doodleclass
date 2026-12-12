# Canvas Atlas - One-page Solution Pitch

**A personal visual classroom, powered by conversation, interactive explanations and voice.**

## The problem

Independent study can become a one-way experience: a student reads an answer or watches a video but still needs someone to explain the difficult part, draw it out, and respond to questions. Access to individual teaching support is uneven, especially across language preferences.

## Our solution

Canvas Atlas is a personalized AI teaching companion that makes self-paced study feel like learning with a teacher at a whiteboard. Students start with a topic or their own study material. The tutor explains in voice, builds diagrams and supported interactive experiments, and responds to follow-up questions. Learners can request a simpler explanation, another example, or greater depth, then pause, replay, and continue at their own pace.

## What makes it different

The core experience connects spoken explanations with editable visuals and exploration in one lesson. Students can manipulate supported models rather than only read about them. Explicit learning preferences and conversational feedback guide the teaching experience. Saved lessons preserve progress, while downloadable notes summarize what the learner actually studied.

## How Gnani AI contributes

Gnani AI text-to-speech adds selectable teacher voices through its Timbre models, with language options including English and Hindi. It speaks the approved lesson text through the same playback system that coordinates visual explanations. Students connect their own Gnani key in Settings, choose a compatible voice, and preview it. ElevenLabs and local narration remain available as independent options.

## Built for responsible learning

Input and output safety checks aim to block explicit sexual content and harmful instructions while allowing clinical, syllabus-based biology. Local lesson storage and OS-encrypted API keys protect saved work and connections. Spoken text is sent to the selected cloud voice provider; local microphone recognition stays on the device.

## Technology and current status

A working Windows desktop MVP built with Electron, React, TypeScript and SQLite; Konva for the 2D canvas, Three.js for supported 3D views, and JSXGraph/Matter.js for supported explorations. Teaching integrations include ChatGPT, Gemini and Groq. Gnani connection and voice preview have been confirmed in the app. The goal is to complement classroom teaching and make independent learning more personal and approachable.

**Project:** https://github.com/doodleclass/doodleclass7
