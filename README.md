# Fieldwork Math Tutor

[Open the practice desk](https://clladare.github.io/fieldwork-math-tutor/)

Sign in with a personal Puter account to practice math from Grade 1 through Calculus BC. Write with a mouse, finger, or pressure-sensitive pen, then write or type the final answer. The tutor reads the final answer separately from the work. For handwritten steps, it can inspect a close-up and see how strokes were added. It checks a suspected mistake before marking the first supported error. A step whose location is unclear gets a text correction. **Recheck written steps** rereads a saved sheet and refreshes its feedback without counting another attempt.

## Practice and placement

Expand the whiteboard to keep the question above your work. Choose **Pan** and drag to make room in any direction. With touch, use two fingers to pan or pinch to zoom. The zoom controls work with a mouse, and **Fit all writing** brings the whole solution back into view. Submitting sends the full written solution, including work beyond the current screen.

New students start with Grade 1 practice. An initial placement quiz can start at any course so an experienced student can demonstrate what they know. Passing a level unlocks the next course and all earlier levels. For example, passing Grade 8 unlocks Algebra I. The highest earned level carries forward until an instructor sets a new starting point.

The math track covers 73 skills across 14 levels. Grades 1–8 lead into Algebra I, Geometry, Algebra II, Precalculus, Calculus AB, and Calculus BC. Practice can mix skills or repeat a selected skill. A placement quiz probes missed skills and ends after five misses, mastery at the top course, or 56 questions.

## Ask about a step

After a review, select a highlighted line or correction directly on the whiteboard to discuss that handwriting. In the expanded board, the conversation opens alongside the work. You can also choose **Ask about a step** under Tutor notes. In practice, the menu includes the worked solution steps. Type a question or record a short explanation. You can edit the voice transcript before sending it. The tutor can revisit the original handwriting and answer follow-up questions about that step. During placement it gives guidance without disclosing the solution.

Conversations are saved with the reviewed problem. When you send a question, the tutor receives that step’s recent exchange and the submitted work. Voice transcription sends the recorded clip through Puter to OpenAI. The text of the conversation is retained, and the recording is discarded.

## Problem history

Open **History** to browse checked problems by subject, skill, level, practice or quiz, and correct or incorrect result. Select a problem to see the submitted work, answer, corrections and discussion, including at levels above the current practice limit. A past quiz opens for follow-up questions in practice mode. At an unlocked level, **Practice this problem** starts the same question with a clean board and a separate score. You can continue practicing that skill or use **Return to previous session** to go back to the practice or placement question you left.

Earlier versions kept recent feedback and one board per tab. History recovers these records when available. For older summary-only entries, you can ask the tutor about the saved result or practice the recorded skill. A private worksheet file can be attached to its matching original result in the [worksheet viewer](./review.html).

## Timed practice

Choose a level and skill, then select **Timed practice**. Each new question starts its own clock. The clock pauses for hidden tabs, unfocused windows, open dialogs, and review requests. **Progress** shows daily timed accuracy, counts, and the average time of first-try correct responses. Filter by course, skill, and date to compare like problems.

## Instructor access

The designated instructor sees **Instructor** after signing in. Create a named student and give the private invitation link to that learner. The student opens it, signs in with their own Puter account, and accepts read-only sharing. Open a student record for placement, problem history, and timed trends. Students who joined with summary-only sharing can enable worksheet access from **Manage instructor sharing** in their account. **Generate notes** summarizes up to 20 recent first-scored reviews and recommends specific areas to practice. The instructor can also open **My account**.

To change a student's access, open **Instructor**, select the student, choose their **Highest practice level**, and select **Save level**. The student can practice that level and all earlier levels. To let them advance, choose **Use quiz placement** and save again. They keep the level you assigned. A new quiz starts at their highest available level by default and adapts as they answer. For example, if you assign Grade 2, returning to quiz placement keeps them at Grade 2. Passing Grade 2 in a new quiz unlocks Grade 3. Earlier quiz scores and worksheets remain in History. The student's open desk checks for changes when they return to the tab and once a minute while it is visible.

Puter enforces account-specific storage and the read-only grant to the instructor. The public app pins a fingerprint of the instructor’s verified identity. Each student can stop sharing from their account menu. Instructor notes are stored in the instructor’s private account. [Puter KV sharing](https://docs.puter.com/KV/share/)

## Accounts and data

To switch between instructor and student, click the username at the top of the desk and select **Switch account**. In Puter, select the student’s username or **Add Another Account** to sign in with the student’s existing credentials. The desk shows the selected username. A student invitation also offers **Switch account** and keeps the invitation open for the student to accept. [Choose a tutor account](https://clladare.github.io/fieldwork-math-tutor/#switch-account)

GitHub Pages serves the static app. The browser loads Puter when a tester opens sign-in or returns with a connected account. Puter handles authentication and routes the problem and labeled board images to OpenAI on submission. GPT-6.1 Terra reads handwriting. A suspected error in the written steps can trigger a second reading using the same provider. Reviews and rechecks use the tester’s Puter AI allowance. [Puter usage](https://docs.puter.com/user-pays-model/) · [Account age requirements](https://puter.com/terms)

Each tab keeps its unfinished desk in session storage. Checked worksheets are saved in account-scoped IndexedDB and synced to private Puter storage, alongside progress and timing records. When the student shares worksheet history, their instructor receives read-only access to the submitted boards, answers, feedback and discussions. A failed review or unreadable answer leaves the score unchanged. Legacy totals and placement carry forward.

## Run locally

Serve this directory with a static HTTP server, for example `python -m http.server 8000`, then open `http://localhost:8000`. Run `node --test` with Node 24 to check curriculum, review, access, and tracking behavior. GitHub Pages publishes the root of the main branch. The app needs no build step or application API key.

The bundled DM Sans and DM Serif Text fonts include their Open Font Licenses in the assets directory.
