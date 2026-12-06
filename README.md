# Fieldwork Math Tutor

[Open the practice desk](https://clladare.github.io/fieldwork-math-tutor/)

Fieldwork is a standalone math tutor for grades 1–8. Write with a mouse, finger, or pressure-sensitive pen, then put the result in the separate answer box. Sign in with Puter for OpenAI review of both the reasoning and final answer. Guest mode checks typed final answers locally.

## Practice and placement

The curriculum generates questions from 32 skills. Each has a checked solution and a worked explanation. Practice stays at the chosen grade. A placement quiz moves up after correct answers on different skills and follows a miss with a simpler problem on the same skill. Five misses, mastery at grade 8, or a limit of 32 questions ends the quiz. Placement unlocks practice at the assigned grade and each lower grade. Placement is an estimate from this prototype’s question bank.

## Accounts and data

GitHub Pages serves the static app. The browser loads Puter when a tester opens sign-in or returns with a connected account. Puter handles authentication and routes the two labeled handwriting images and problem to OpenAI on submission. It also handles the tester’s AI allowance. [Puter usage](https://docs.puter.com/user-pays-model/) · [Account age requirements](https://puter.com/terms)

Each tab keeps its current board and feedback in session storage. The app saves aggregate counts, skill results, and placement locally and syncs those summaries to the signed-in user’s private Puter key-value store. Submitted images and answer text are excluded from progress sync. A failed review or unreadable answer leaves the score unchanged.

## Run locally

Serve this directory with a static HTTP server, for example `python -m http.server 8000`, then open `http://localhost:8000`. Run `node --test tests/curriculum.test.mjs` to check the curriculum and placement rules. GitHub Pages publishes the root of the main branch. The app needs no build step or application API key.

The bundled DM Sans and DM Serif Text fonts include their Open Font Licenses in the assets directory.
