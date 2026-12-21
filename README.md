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
   and a version for a computer's web browser at
   `https://github.com/YOUR-NAME/trivia-pro/releases/download/latest/trivia-pro-browser.html`
5. The **Build questions** run also starts by itself (about 15-20 minutes). It builds the full
   question set from Wikidata and Wikipedia and publishes it on a branch called `questions`.
   After that, "Update questions" in the game downloads it in seconds. It builds a new set every
   week and whenever the question code changes, and you can start it yourself from the Actions
   tab (Build questions > Run workflow). It checks every morning, so if Wikidata couldn't be
   reached (a red X in the Actions tab), it simply tries again the next day. Once it has run, the next app build also packs
   the newest questions into the app, so a fresh install has questions straight away.
   (GitHub pauses scheduled runs in a repository with no activity for 60 days; uploading any
   change, or pressing "Run workflow", starts them again.)
   Note: in December 2026 Wikidata was temporarily refusing requests from GitHub's servers
   ("Suspected cause of WDQS instability; will reenable access shortly"). Until it lets them
   through again, "Update questions" builds the questions in the game itself, more slowly.
6. A web browser saves `trivia-pro-browser.html` to your Downloads folder rather than opening it;
   open it from there.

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
- "Update questions" says "Building questions from Wikidata… this takes a while": it couldn't
  download the ready-made set (the Build questions run hasn't finished yet, or it failed), so it
  is building the questions itself, which can take 20 minutes or more. Check the Actions tab.
- After pressing "Update questions", the title screen says "Couldn't reach the internet" while
  the box is online: tell Claude what the screen says.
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
- Sports: American athletes' sports, stadiums, team cities
- History: inventions and discoveries, wars (when they began and ended)
- Business: products and their makers, and American cars by brand ("Which car brand makes the
  Camaro?", "Which of these cars is made by Jeep?"; models built abroad for other markets, like the
  Ford Mondeo, are left out)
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
  movement begin?", "In which city did the Million Man March take place?", "Who founded the Latter
  Day Saint movement?", "Which of these took place in 1995?". Who "organized" an event is not
  asked (Wikidata's answers are often disputed), and a year is skipped when Wikidata records
  more than one (the American Revolution: 1763 and 1765). And, now and then, the
  most famous Supreme Court decisions (about ten, such as Roe v. Wade and Brown v. Board of
  Education): "In what year did the Supreme Court decide Brown v. Board of Education?". Court cases
  are less widely known, so only about 1 game in 8 includes them at all, and even then they come up a
  quarter as often as other History & people topics: about 1 game in 50 has one (down from 2 in 5). Neutral
  facts only (when, where, who); new events appear once Wikidata records them.
- Influences: "Which of these was a major influence on Bob Dylan?" (American musicians and bands).
  Wrong choices are musicians born at least 20 years after the subject, so none could have shaped
  the subject's music, even if Wikidata's list of influences is incomplete.
- Food and drink: dishes, cheeses, drinks
- The app starts instantly with the questions saved on the device, or the set packed into the
  app when it was built. It only downloads new questions when you press "Update questions".
- How "Update questions" works: GitHub's "Build questions" run does the slow part every week:
  about 75 Wikidata queries, the giveaway and accuracy checks, and the Wikipedia page views,
  with exactly the same code the game uses (`tools/build-questions.js` runs the game's own
  `questions.js`). The game then downloads the finished file (about 0.7 MB compressed) in
  seconds. Only if that file can't be reached does the game build the questions from Wikidata
  itself. That fallback is slow because Wikidata limits how much query time each user gets per
  minute, and a full build needs about 17 minutes of it; when Wikidata says "slow down" the game
  waits as asked and runs one query at a time, and queries that fail get one more try at the end.
- Add a topic: one line in the TOPICS list in `app/src/main/assets/questions.js`.
- Each game uses at most 2 questions from any one topic.
- Downloaded questions are saved on the device, so the game keeps working offline afterwards.
- "Clear questions" on the title screen deletes the downloaded questions and the record of which
  ones were already asked; the game then uses the set packed into the app, if there is one, until
  you press "Update questions". It asks first, with "Cancel" selected, and keeps your best scores
  and Timed/Not timed and sound settings.
- Wikidata is community-edited, so an occasional odd question is possible.
- Tested against the live Wikidata and Wikipedia (December 2026): a full build takes about
  10-15 minutes from a program like the GitHub run (75 queries, two at a time) and gives roughly
  26,000 questions. Every query finishes well inside Wikidata's 60-second limit; queries that
  time out on a busy day, or whose connection drops, are tried again.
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
  every subject (50 articles per request, one request at a time, as Wikipedia asks) and re-rates
  each question. If Wikipedia asks the game to slow down, it waits as told, but gives the page-view
  step at most 6 minutes; any subjects not looked up by then keep their Wikidata rating.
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
  by how familiar they are to Americans: Canada, Mexico, the UK, France and Japan come early,
  and only about 70 countries Americans know well are asked about at all (not Georgia, Cameroon
  or Botswana).
- Foreign subjects are left out entirely, even from question 15, unless they are among the 15
  best known in their topic AND English Wikipedia readers visit them about 2,500+ times a day (the
  Eiffel Tower, the Mona Lisa, Isaac Newton; for topics with fewer readers, like cheeses, 60% of
  what counts as very famous there). The same goes for foreign wrong choices: an American question
  never offers the Potala Palace or the Mordovia Arena as a choice. A foreign question that passes
  is never asked before question 6. When page views can't be checked, foreign subjects and choices
  are left out altogether, rather than judged by how many Wikipedias cover them (worldwide fame:
  the Mahabharata is famous, but not to most Americans).
- Fictional characters come only from American, British or Canadian works (Star Wars, Disney,
  Marvel, Friends, Harry Potter), never epics like the Mahabharata or Journey to the West.
- Products are things people use: no currencies, stadiums, buildings, bridges or spacecraft.
  Aircraft appear only when very famous (most aircraft makers and models are unfamiliar to players).
  Titles of list or overview articles ("List of...", "...at a glance") are never used.
- American places are asked by state ("In which US state is the Golden Gate Bridge?"), never
  "In which country...?", whose answer would always be "United States". American food and drink
  is asked by maker ("Which company makes Gatorade?"): Wikidata rarely records which state a dish
  comes from, so there are no "Which state…" food questions.
- When picking each question, the game passes over foreign subjects 80% of the time if an
  American or country-neutral question fits. In a simulated download, about 76% of questions are
  American, 1% foreign (world-famous only) and 23% have no country (science, animals...).
- Harder questions also get closer, more obscure wrong choices (and closer years).
- The four choices are always clearly different: no two share a distinctive word ("Airbus
  Helicopters" next to "Airbus Commercial Aircraft", "North America" next to "South America",
  "Laura Bush" next to "Barbara Bush", "Niger" next to "Nigeria"). Generic words ("Stadium",
  "Memorial", "Summer Olympics") and common first names ("John Adams" and "John Tyler") are fine.
  A question that can't get three such wrong choices, or whose subject's name gives the answer
  away ("Which company made the Airbus A340?"), is dropped.
- `node tools/difficulty-report.js` shows how a typical download spreads over the 10 levels.
  The build checks that every level has questions from several topics, that subjects get less
  famous as the level rises, and that games start with household names and end with expert ones.

## Variety of subjects
The same star can be behind many different questions (Lady Gaga is a song's performer, an album's
artist, an 80s-2000s music answer, a genre question and a birth-state question). So the game
tracks the people and things each question is about, not just its wording:
- Within a game, no subject is used twice, and an earlier answer isn't offered as a wrong choice.
- Answers shared by many questions are picked less often: "New York City" answers dozens of
  questions (sitcoms, landmarks, monuments, protests, teams...), so each of them counts for less when
  a question is chosen. Recent games' answers are remembered too and avoided as answers whenever
  anything else fits. Years are not counted ("In what year...?" answers naturally repeat).
- The subjects of about the last 7 games are remembered (with names of star answers), and questions
  about them, or offering them as wrong choices, are passed over whenever anything else fits.

## Question quality check
Every question is checked by `app/src/main/assets/quality.js` before it can appear.
A question is rejected if it gives away its answer: the answer appears in the
question (including number words, e.g. "seven-continent" for 7), or a word only the
right answer has also appears in the question (e.g. "capital of Mexico" -> "Mexico City").
Shortened names, compound words and initials count too: "Philly" gives away Philadelphia,
"Juneteenth" June, "catfish" fish, "NYC" New York City. A city in a subject's name gives away its
state, so "Chicago-style pizza", the band Chicago or the Chicago Water Tower are never asked
"In which US state...?".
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

Accuracy checks on Wikidata's facts (each from a real error found while playing):
- Sports: the answer's sport must agree with the person's description. Shawn Michaels is described
  as a "professional wrestler", but Wikidata's sport for him is American football, so he is skipped.
- Shared names: a person whose English Wikipedia article needs a qualifier ("John Smith
  (footballer)") shares the name with someone better known, so they aren't asked about.
- Music genres: every genre Wikidata lists for an artist must belong to one family (rock, pop,
  country, jazz, blues, soul/R&B, hip hop, folk), and the description must not name another.
  Jerry Garcia's genres include psychedelic rock, bluegrass, folk rock and R&B, so he is skipped
  (he was being called "R&B").
- Music questions are about people known for music first ("American singer and actress", not
  "American actress and singer") and described as American.
- Band members: the person may be at most 3 times as famous as the band, so solo stars aren't asked
  about side projects (Elvis Presley and the "Million Dollar Quartet").
- Couples: both people must have exactly one recorded spouse (Wikidata wrongly lists Brenda Song as
  Macaulay Culkin's wife; he has two recorded spouses, so neither is asked about).
- Holidays are real holidays and observances, not annual events (Met Gala, parades).
- Movements leave out religious groups, organizations, agencies and policies, and ask a year only
  when Wikidata records it to the exact year (not "1800" for the Underground Railroad) and the
  event didn't span several years.
- Moons with provisional names ("S/2004 S 31": the letter names the planet) are left out, as are
  numbered minor planets in inventions and wine labels' "DOC"/"DOCG".

Questions say what a subject is when its name alone may not, using Wikidata's short English
description: "Who is credited with inventing or discovering the smaller and outer moon of Mars known
as Deimos?", "Which of these is the American astronomer Asaph Hall credited with…?", "Who wrote the
1925 novel "The Great Gatsby"?", "Who founded the American technology company Apple Inc.?"
A description is skipped when it would give away the answer ("novel by Harper Lee"), is long or
awkward, or describes an everyday thing that needs no introduction (the telephone).
When no description can be used, the question names the kind of thing from its Wikidata class,
made plain ("aircraft model" -> "aircraft", "natural satellite" -> "moon"): "Which company made the
Phoenix aircraft?", "In which city is the stadium Lambeau Field?", "In which country is the Taj
Mahal?", "In which city are the New England Patriots based?", "In which country is the city of Kyoto?".
The wording is plain English: "the newspaper The New York Times" or just "The Washington Post", not
"the website known as…"; "known as" is kept only where a kind has "of" in it ("the moon of Mars known
as Deimos"). Towns and cities are named alone ("In what year was Philadelphia founded?", never "the
county seat known as Philadelphia"), and dates are left out of descriptions ("the jet airliner", not
"the 1991–2012 jet airliner family"). Landmark, place, team and food questions
use only the kind, since their descriptions often name the answer. No kind is added when the name
already says it (Wembley Stadium, Mount Fuji) or the class says nothing useful ("tourist attraction").

The build runs `node tools/check-questions.js` first and stops if any Wikidata topic fails
to build valid questions, if games don't climb in difficulty or repeat too soon, if question 1
lacks variety, or if Isaiah J. Milo's confidence stops matching his accuracy.
