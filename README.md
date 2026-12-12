# Who Wants to Be a Trivia Pro (Android TV / Google TV)

## Install on an onn box (or any Google TV / Android TV)

### Part 1: Build the app on GitHub (free, one time)
1. Make a free account at github.com and create a new **public** repository
   (for example `trivia-pro`).
2. Unzip `trivia-pro-android-tv.zip`. On the repository page choose
   "uploading an existing file" and drag in everything **inside** the
   `trivia-pro` folder, including the `.github` folder.
   On a Mac, press Cmd+Shift+. in Finder to show hidden folders like `.github`.
3. Click "Commit changes". Open the **Actions** tab (click "enable" if asked).
   The "Build APK" run starts by itself and takes about 3-5 minutes.
4. When it shows a green check, the app is published at:
   `https://github.com/YOUR-NAME/trivia-pro/releases/download/latest/trivia-pro.apk`

### Part 2A: Install on the box with the Downloader app (no computer needed)
1. On the box: Settings > System > About, then select "Android TV OS build"
   7 times until it says you are a developer.
2. Install **Downloader by AFTVnews** from the Google Play Store on the box.
3. Settings > Apps > Security & restrictions > Unknown sources: turn on **Downloader**.
4. Open Downloader, type the link from Part 1 step 4, and choose Go, then Install.
   Tip: make a short link first with a free URL shortener so it's quicker to type.
5. Open it from Apps > See all apps > "Who Wants to Be a Trivia Pro".
   You can add it to your favorites row from there.

### Part 2B: Install from a computer with adb (works even if Downloader is blocked)
1. Do Part 2A step 1, then Settings > System > Developer options:
   turn on **USB debugging**, and **Wireless debugging** if your box shows it.
2. Install Android "SDK Platform-Tools" on the computer (free from Google).
3. Wireless debugging: choose "Pair device with pairing code", then on the computer run
   `adb pair <IP:port> <code>` and `adb connect <IP:port>` using the numbers on screen.
   Older boxes without Wireless debugging: `adb connect <box IP address>:5555`.
4. Download `trivia-pro.apk` and run `adb install -r trivia-pro.apk`.

### Updating
Upload changed files to the repository; GitHub rebuilds and replaces the file at the
same link. Install it again the same way; your scores and saved questions are kept.

### If something goes wrong
- "App not installed": uninstall the old copy (Settings > Apps) and try again.
- After pressing "Update questions", the title screen says "Couldn't reach Wikidata" while
  the box is online: the live questions are being blocked; tell Claude what the screen says.
- No sound: check "Sound: On" on the title screen and the TV volume.
- The build fails on GitHub: open the failed run, copy the red error text, and send it to Claude.

Note: `app/debug.keystore` is a throwaway signing key for personal use, not a secret.

## Questions
Fetched from Wikidata (the fact database behind Wikipedia), with no cap on how many, across 44 topics:
- Geography: capitals, continents, currencies, official languages, landmarks, mountains,
  US state capitals, cities, islands
- Music by decade: 80s, 90s and 2000s songs and albums (who released it, and what year)
- Arts and entertainment: paintings, sculptures, classical music, musicals, albums, songs, bands,
  TV series creators, TV networks, video games, film directors, film release years,
  "which of these movies starred…", "which of these actors starred in…", books, fictional characters
- Science and nature: moons, chemistry, Nobel Prizes, animal types
- History and people: US presidents in order, founders, architects, Olympic host cities
- Sports: athletes' sports, athletes' countries, stadiums, team cities
- Business: products and their makers
- Food and drink: dishes, cheeses, drinks
- The app starts instantly with the questions saved on the device. It only downloads
  new questions when you press "Update questions" on the title screen; you can keep
  playing while it updates, and new questions are used as each topic arrives.
  All questions come from Wikidata: on a fresh install, press "Update questions" (with the
  internet connected) before the first game.
- Add a topic: one line in the TOPICS list in `app/src/main/assets/questions.js`.
- Each game uses at most 2 questions from any one topic.
- Downloaded questions are saved on the device, so the game keeps working offline afterwards.
- Wikidata is community-edited, so an occasional odd question is possible.
- Crowd vote and Call Isaiah J. Milo are simulated.
All music and sound effects are original, composed in `audio.js`; toggle them on the title screen.
They are pre-rendered into recordings (`sounds.js`, played by `sound.js`) so a low-power TV box
only plays recordings back, which keeps the sound smooth. If a device can't decode them, the game
composes the sound live instead. After changing anything in `audio.js`, re-render with
`node tools/render-audio.js` (needs Node, Playwright and ffmpeg) or ask Claude to do it.

## Exiting
"Exit" on the title and end screens (or Back on the title screen) asks first, then closes
the app completely: sound stops, it leaves the recent-apps list and its process ends.
Opening the game while it's still running returns to it instead of starting a second copy,
and pressing Home pauses the sound and the countdown until you come back.

## Play modes
- **Timed:** a countdown in the top-right corner. 15 seconds for questions 1-5,
  25 for 6-10, 35 for 11-14 and 50 for question 15. The clock keeps running during
  the "final answer?" prompt, stops when an answer is locked in, and pauses while a
  crowd vote or a call to Isaiah J. Milo is happening. Running out of time ends the
  game like a wrong answer (you keep your last safe level).
- **Not timed:** no clock.
Best scores are kept separately for each mode. Change the times in `TIME_LIMIT` in `game.js`.

## Difficulty climb
Every question has a difficulty from 1 (almost everyone knows it) to 10 (expert).
`app/src/main/assets/ladder.js` builds each game so question 1 is difficulty 1,
question 15 is difficulty 10, and no question is ever easier than the one before:
1, 2, 2, 3, 4, 4, 5, 6, 6, 7, 7, 8, 9, 9, 10.
- Each question's difficulty = how hard that kind of question is (e.g. "what year" questions
  are harder than "which country") + how little known the subject is.
- "Little known" is measured by how many Wikipedia language editions cover the subject, on an
  absolute scale (so it doesn't depend on how many items a topic downloads). Kinds of things
  that are covered by fewer editions overall (dishes, products, songs) use their own range.
- Small fixed sets where every subject is well covered (countries, US states, Olympics,
  presidents, elements, Nobel Prizes) are ranked within the set instead.
- Harder questions also get closer, more obscure wrong choices (and closer years).
- `node tools/difficulty-report.js` shows how a typical download spreads over the 10 levels.
  The build checks that every level has questions from several topics, that subjects get less
  famous as the level rises, and that games start with household names and end with expert ones.

## Question quality check
Every question is checked by `app/src/main/assets/quality.js` before it can appear.
A question is rejected if it gives away its answer: the answer appears in the
question (including number words, e.g. "seven-continent" for 7), or a word only the
right answer has also appears in the question (e.g. "capital of Mexico" -> "Mexico City").
Questions with duplicate or empty choices are rejected too.
The build runs `node tools/check-questions.js` first and stops if any Wikidata topic fails
to build valid questions, if games don't climb in difficulty or repeat too soon, if question 1
lacks variety, or if Isaiah J. Milo's confidence stops matching his accuracy.
