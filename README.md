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
Fetched from Wikidata (the fact database behind Wikipedia), with no cap on how many, across 61 topics
in 11 categories: Geography, Science & nature, History & people, Arts & literature, Movies & TV,
Music, Sports, Food & drink, Business & technology, Pop culture & Americana, and American history
& society. Each question picks a category first (each
equally likely), avoiding categories used in the last few questions, so questions 1-5 come from
five different categories, and at most 3 questions per game come from one category.
Each topic asks a mix of who, what, when, where and how: for example "Who painted the Mona Lisa?",
"Which of these paintings is by Leonardo da Vinci?", "In what year was the painting completed?",
"How tall is Mount Everest?". Games avoid asking the same kind of question twice in a row.
Topics:
- Geography: capitals, continents, currencies, official languages, landmarks, mountains,
  US state capitals, cities, islands
- Music by decade: 80s, 90s and 2000s songs and albums (who released it, and what year)
- More US music: release years for other eras, the genre an artist is best known for, which band a
  musician was in, the year a band formed, the state a band formed in, and musicians' birth states
- Movies, TV and music are US-based only: American films (directors, release years, "which of
  these movies starred...", "which of these actors starred in..." with American actors), American
  TV series and their networks, songs and albums by American artists, American musicals,
  classical pieces by American composers, and the US state where an American band was formed.
- Arts and entertainment: paintings, sculptures, classical music, musicals, albums, songs, bands,
  TV series creators, TV networks, video games, film directors, film release years,
  "which of these movies starred…", "which of these actors starred in…", books, fictional characters
- Science and nature: moons, chemistry, Nobel Prizes, animal types
- History and people: US presidents in order, founders, architects, Olympic host cities
- Sports: athletes' sports, athletes' countries, stadiums, team cities
- History: inventions and discoveries, wars (when they began and ended)
- Business: products and their makers
- Pop culture & Americana: US holidays ("In which month do Americans observe Labor Day?", "On what
  date do Americans celebrate Independence Day?"), city nicknames ("Which US city is nicknamed
  "The Windy City"?"), franchises ("Which franchise does the character Darth Vader come from?"),
  famous American couples ("Who has been married to Beyoncé?", people with one known spouse only)
- American monuments, memorials and statues by city ("Where is the Lincoln Memorial?"), and
  American landmarks by city ("In which city is the Space Needle?"), as well as by state
- Sitcoms: where American sitcoms are set ("In which city is the sitcom "Frasier" set?"), real US
  cities only
- American history & society: the movements, protests, marches, rallies and riots that shaped
  American society, as recorded in Wikidata (the civil rights movement, the Me Too movement, the
  Million Man March, the Stonewall riots, the No Kings protests...): "In what year did the Me Too
  movement begin?", "In which city did the Million Man March take place?", "Who organized the March
  on Washington for Jobs and Freedom?", "Which of these took place in 1995?". And landmark Supreme
  Court decisions: "In what year did the Supreme Court decide Brown v. Board of Education?". Neutral
  facts only (when, where, who); new events appear once Wikidata records them.
- Influences: "Which of these was a major influence on Bob Dylan?" (American musicians and bands).
  Wrong choices are musicians born at least 20 years after the subject, so none could have shaped
  the subject's music, even if Wikidata's list of influences is incomplete.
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
- "Little known" is measured by how often English Wikipedia readers visit the subject's article
  (average daily page views over the last 60 days): about 100 a day or fewer is little known,
  4,000+ is very famous. After downloading from Wikidata, "Update questions" looks these up for
  every subject (50 articles per request) and re-rates each question.
- A question is rated by the least-visited article a player must know. "Which of these is
  Douglas Engelbart credited with inventing?" needs Engelbart, not just the computer mouse.
- Why not just count Wikipedia language editions? Some subjects are covered by almost every
  small Wikipedia (Esperanto, L. L. Zamenhof, nobelium) without being familiar to Americans.
  Language editions are only the fallback when page views can't be fetched.
- Safety net: if page views would leave far fewer easy questions than before (under 40%), each
  question's two ratings are averaged, so questions 1-5 never run short.
- Small fixed sets where every subject is well covered (countries, US states, Olympics,
  presidents, elements, Nobel Prizes) are ranked within the set instead.
- Players are American, so familiarity is judged from a US point of view. In topics that mix
  American and foreign subjects (landmarks, teams, stadiums, books, inventions, athletes, wars...),
  American subjects count as easier and foreign ones as harder, unless they're world-famous
  (the Eiffel Tower, Real Madrid). Countries (capitals, currencies, languages, continents) are ranked
  by how familiar they are to Americans: Canada, Mexico, the UK, France and Japan come early;
  Georgia, Cameroon or Moldova come late. A country that shares a US state's name is written in
  full ("the country of Georgia").
- Foreign subjects are left out entirely, even from question 15, unless they are among the best
  known in their topic worldwide AND English Wikipedia readers visit them about 2,600+ times a
  day (the Eiffel Tower, the Mona Lisa, Harry Potter, Isaac Newton). Both checks are needed:
  Arjuna and the Mahabharata get many English page views from readers in India, and Esperanto is
  covered by almost every Wikipedia. Hard questions come from lesser-known American subjects.
- The least familiar 40% of the remaining countries (beyond the very and fairly familiar ones)
  are left out of capitals, currencies, languages and continents.
- Products are things people use: no currencies, stadiums, buildings, bridges or spacecraft.
  Titles of list or overview articles ("List of...", "...at a glance") are never used.
- American places are asked by state ("In which US state is the Golden Gate Bridge?"), never
  "In which country...?", whose answer would always be "United States". The same goes for
  American food and drink ("In which US state was the Buffalo wing first made?", "Which company
  makes Gatorade?").
- When picking each question, the game passes over foreign subjects 80% of the time if an
  American or country-neutral question fits. In a simulated download, about 76% of questions are
  American, 1% foreign (world-famous only) and 23% have no country (science, animals...).
- Harder questions also get closer, more obscure wrong choices (and closer years).
- `node tools/difficulty-report.js` shows how a typical download spreads over the 10 levels.
  The build checks that every level has questions from several topics, that subjects get less
  famous as the level rises, and that games start with household names and end with expert ones.

## Variety of subjects
The same star can be behind many different questions (Lady Gaga is a song's performer, an album's
artist, an 80s-2000s music answer, a genre question and a birth-state question). So the game
tracks the people and things each question is about, not just its wording:
- Within a game, no subject is used twice, and an earlier answer isn't offered as a wrong choice.
- The subjects of about the last 7 games are remembered (with names of star answers), and questions
  about them, or offering them as wrong choices, are passed over whenever anything else fits.

## Question quality check
Every question is checked by `app/src/main/assets/quality.js` before it can appear.
A question is rejected if it gives away its answer: the answer appears in the
question (including number words, e.g. "seven-continent" for 7), or a word only the
right answer has also appears in the question (e.g. "capital of Mexico" -> "Mexico City").
A country's adjective counts as the country: "Cuban" gives away Cuba, "French" France, "Thai"
Thailand, "British" or "Scotch" the United Kingdom, "American" the United States. So "Which of
these countries uses the Cuban peso?" is rejected, and "What is the official currency of Cuba?"
shows currencies without the country word ("Peso", "Dollar", "Yen").
Questions with duplicate or empty choices are rejected too. Saved questions are checked again
every time a game starts, so a giveaway is skipped as soon as a new build is installed.

People must really be the kind of person the question says:
- "Which of these actors starred in…" only counts real acting roles. Wikidata's cast lists also
  include people seen only in archive footage, in a cameo, uncredited, or playing themselves
  (e.g. Gerald Ford in "Forrest Gump"). They are never the answer, and only people whose
  occupation is acting are offered as choices.
- "Who painted / wrote / directed / sculpted / created / designed…" answers must be people,
  not a workshop, studio or firm.
- "Which of these athletes…" offers only athletes, and "Which of these musicians…" only musicians.

Questions say what a subject is when its name alone may not, using Wikidata's short English
description: "Who is credited with inventing or discovering the smaller and outer moon of Mars known
as Deimos?", "Which of these is the American astronomer Asaph Hall credited with…?", "Who wrote the
1925 novel "The Great Gatsby"?", "Who founded the American technology company known as Apple Inc.?"
A description is skipped when it would give away the answer ("novel by Harper Lee"), is long or
awkward, or describes an everyday thing that needs no introduction (the telephone).
When no description can be used, the question names the kind of thing from its Wikidata class,
made plain ("aircraft model" -> "aircraft", "natural satellite" -> "moon"): "Which company made the
Phoenix aircraft?", "In which city is the stadium known as Lambeau Field?", "In which country is the
mausoleum known as the Taj Mahal?", "In which city is the football team known as the New England
Patriots based?", "In which country is the city of Kyoto?". Landmark, place, team and food questions
use only the kind, since their descriptions often name the answer. No kind is added when the name
already says it (Wembley Stadium, Mount Fuji) or the class says nothing useful ("tourist attraction").

The build runs `node tools/check-questions.js` first and stops if any Wikidata topic fails
to build valid questions, if games don't climb in difficulty or repeat too soon, if question 1
lacks variety, or if Isaiah J. Milo's confidence stops matching his accuracy.
