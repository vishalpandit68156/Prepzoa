# Prepzoa

Interview practice app for Mac and Windows. An AI interviewer asks questions, you answer in your own words (by speaking or typing), and an AI coach gives you a score, feedback and a stronger version of your answer.

## Features
- **Mock Interview:** choose a focus (HR, technical, projects, DSA, web dev or custom). Questions can be read aloud. Speak or type your answer, then click **Submit for review** to get a score out of 10, what worked, what to improve, and a stronger version built from your own facts.
- **Hint:** tips on how to structure your answer (for example STAR), without writing it for you.
- **MCQ practice:** Aptitude, DSA, DBMS, OS, OOP, Networks, JavaScript or a custom topic. AI-generated questions, or a built-in offline bank that works without an API key.
- **History:** every interview and quiz is saved, and "Get feedback" reviews a whole session.
- Your API key is stored encrypted on your computer.

## Requirements
- Node.js 20+ (https://nodejs.org)
- An OpenAI API key (https://platform.openai.com/api-keys)

## Run in development
```bash
npm install
npm start
```
When the app opens, paste your API key in **Settings** and click **Save**.

## Build installers

### Mac (must be built on a Mac)
```bash
npm install
npm run dist:mac
```
`dist/` will contain `Prepzoa-mac-arm64.dmg` (Apple Silicon) and `Prepzoa-mac-x64.dmg` (Intel).
The app is not signed, so the first time you open it, right-click the app and choose **Open**.

### Windows (build on Windows)
```bash
npm install
npm run dist:win
```
`dist/` will contain `Prepzoa-win-x64.exe` (installer) and `Prepzoa-win-portable.exe` (runs without installing).
If SmartScreen shows a warning, click **More info → Run anyway**.

### Both at once with GitHub Actions
Push the repo to GitHub, then go to **Actions → Build Prepzoa (Mac + Windows) → Run workflow**.
When it finishes, download `Prepzoa-macOS` and `Prepzoa-Windows` from **Artifacts** at the bottom of the run page.
Pushing a tag such as `v2.0.0` also builds and publishes a GitHub Release (see below).

## Website downloads
The landing page (`website/index.html` and `website/light.html`) has a download popup. Every "Download" button opens it, with a **Mac** button (`.dmg`) and a **Windows** button (`.exe`). The button that matches the visitor's computer is marked "Your computer".

The buttons link to the latest GitHub Release:
- `Prepzoa-mac-arm64.dmg` (Apple Silicon Mac)
- `Prepzoa-mac-x64.dmg` (Intel Mac, small link under the buttons)
- `Prepzoa-win-x64.exe` (Windows installer)

To publish a new version:
1. Change `"version"` in `package.json`.
2. Push a tag: `git tag v2.0.1 && git push origin v2.0.1`
3. GitHub Actions builds the Mac and Windows files and attaches them to a new Release. The website links always point to the newest one, so you don't need to edit the page.

Until the first Release exists, the download buttons will show a GitHub "Not Found" page. To host the files somewhere else, change `BASE` and `FILES` at the top of the popup script (search for `DOWNLOAD POPUP` in the HTML).

## Microphone permission
- **Mac:** the app asks the first time you click Record. If you denied it, go to System Settings → Privacy & Security → Microphone and turn Prepzoa on.
- **Windows:** Settings → Privacy & security → Microphone → turn on "Let desktop apps access your microphone".

## Cost (approx., on your own key)
A 5-question mock interview with voice answers and gpt-4.1 reviews costs roughly ₹3–6. Switching the coach model to gpt-4.1-mini makes it cheaper.

## Where data is saved
- Mac: `~/Library/Application Support/Prepzoa/`
- Windows: `%APPDATA%\Prepzoa\`

## Structure
```
main.js                window, settings, OpenAI calls (the key never reaches the UI)
preload.js             safe IPC bridge
renderer/index.html    UI
renderer/app.js        tabs, streaming, history, settings
renderer/interview.js  mock interview, mic recording, review
renderer/mcq.js        MCQ quiz
renderer/mcq-bank.js   offline questions
build/icon.png         app icon (Mac and Windows icons are generated from it)
.github/workflows/build.yml  builds the Mac and Windows installers and publishes releases
website/              landing pages with the download popup
.htaccess             serves website/ at the domain root
```
