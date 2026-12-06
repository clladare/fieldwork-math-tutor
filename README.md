# Fieldwork Math Tutor

[Open the practice desk](https://clladare.github.io/fieldwork-math-tutor/)

Sign in with a personal Puter account to practice math from Grade 1 through Calculus BC. Write with a mouse, finger, or pressure-sensitive pen, then write or type the final answer. OpenAI reviews both the answer and the working. Numbered marks on a copy of the submitted board identify readable errors and link to proposed corrections. A step whose location is unclear gets a text correction.

## Practice and placement

The math track covers 73 skills across 14 levels. Grades 1–8 lead into Algebra I, Geometry, Algebra II, Precalculus, Calculus AB, and Calculus BC. Each problem has a checked solution and worked explanation. Practice can mix skills or repeat a selected skill. A placement quiz can begin at any course, probes missed skills, and ends after five misses, mastery at the top course, or 56 questions. The highest level passed unlocks the next course for practice, and all earlier levels stay available. For example, a saved Grade 8 pass unlocks Algebra I. A learner who has yet to pass Grade 1 starts there. Passing Calculus BC opens the entire track.

## Timed practice

Choose a level and skill, then select **Timed practice**. Each new question starts its own clock. The clock pauses for hidden tabs, unfocused windows, open dialogs, and review requests. **Progress** shows daily timed accuracy, counts, and the average time of first-try correct responses. Filter by course, skill, and date to compare like problems.

## Instructor access

The designated instructor sees **Instructor** after signing in. Create a named student and give the private invitation link to that learner. The student opens it, signs in with their own Puter account, and accepts read-only progress sharing. Open a student record for placement, recent reviews, and timed trends. **Generate notes** summarizes up to 20 recent first-scored reviews and recommends specific areas to practice. The instructor can also open **My account**.

Puter enforces account-specific storage and the read-only grant to the instructor. The public app pins a fingerprint of the instructor’s verified identity. Each student can stop sharing from their account menu. Instructor notes are stored in the instructor’s private account. [Puter KV sharing](https://docs.puter.com/KV/share/)

## Accounts and data

GitHub Pages serves the static app. The browser loads Puter when a tester opens sign-in or returns with a connected account. Puter handles authentication and routes the two labeled handwriting images and problem to OpenAI on submission. It also handles the tester’s AI allowance. [Puter usage](https://docs.puter.com/user-pays-model/) · [Account age requirements](https://puter.com/terms)

Each tab keeps its current board, marked copy, and feedback in session storage. Private account sync retains aggregate counts, placement, daily skill timing buckets, and recent review feedback. Enrollment shares a bounded summary with the instructor. Raw board images and answer fields stay out of the learning record. A failed review or unreadable answer leaves the score unchanged. Legacy totals and placement carry forward. Historical timings start with the first timed response.

## Run locally

Serve this directory with a static HTTP server, for example `python -m http.server 8000`, then open `http://localhost:8000`. Run `node --test` with Node 24 to check curriculum, review, access, and tracking behavior. GitHub Pages publishes the root of the main branch. The app needs no build step or application API key.

The bundled DM Sans and DM Serif Text fonts include their Open Font Licenses in the assets directory.
