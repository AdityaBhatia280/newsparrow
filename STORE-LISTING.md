# Publishing the Sparrow extension

Run `npm run extension:package`. It writes two store-ready files to `release/`:
- `sparrow-chrome-web-store.zip`: for the Chrome Web Store and Edge Add-ons.
- `sparrow-firefox-addons.zip`: for Firefox Add-ons.

They contain the same code as the site's downloads, without the local test addresses.

## Chrome Web Store (works for Chrome, Brave, Opera, Vivaldi and Arc)

1. Go to https://chrome.google.com/webstore/devconsole, sign in with the Google account that should own Sparrow, and pay the one-time $5 registration fee.
2. Click **New item** and upload `release/sparrow-chrome-web-store.zip`.
3. **Store listing:** fill it in with the text below. Upload the 128×128 icon (`extension/icons/icon-128.png`) and at least one 1280×800 screenshot.
4. **Privacy:** fill it in with the answers below.
5. Click **Submit for review**. Reviews usually take a few days.
6. When it's live, send me the listing link and I'll replace the zip download on the site with an **Add to Chrome** button.

**Edge** (optional): Microsoft Partner Center (https://partner.microsoft.com/dashboard/microsoftedge) takes the same zip, and it's free.
**Firefox** (optional): https://addons.mozilla.org/developers takes `sparrow-firefox-addons.zip`, and it's free. Once approved, Firefox keeps the add-on installed after restarts.

### Listing text

- **Name:** Sparrow: save opportunities
- **Summary** (132 characters max): Double-tap backslash on any program, competition or scholarship page to save it with its deadline, steps and application questions.
- **Category:** Productivity (or Education)
- **Language:** English
- **Description:**

> Found a summer program, competition or scholarship? Tap backslash (  ) twice and Sparrow saves it.
>
> Sparrow is a free planner for high school opportunities. It reads the page you're on and pulls out what you need, so nothing gets lost in a pile of tabs and screenshots:
>
> • The deadline, quoted word for word from the page. Sparrow never guesses a date.
> • The steps to apply, as a checklist you can tick off.
> • Every essay and short-answer question, with its word limit.
> • Eligibility, cost and location, when the page says them.
>
> Everything lands in your list at sparrow.college, with a countdown, one-click "Add to Google Calendar", and a calendar export of every deadline.
>
> ANSWER ONCE, REUSE EVERYWHERE
> Applications keep asking the same things: tell us about yourself, why this field, a challenge you faced. Answer them once in your answer bank, or import your resume. Sparrow drafts each new application's answers from your own words, never invented ones. On the application page, open Sparrow's helper (Alt+Shift+A): it lists the questions, shows your saved answers and AI drafts, and puts the one you pick into the box you choose when you press Insert. Or press "Fill this page for review": Sparrow fills the empty boxes from your profile, saved answers and AI drafts, outlines each one, and stops. It never overwrites what you typed, ticks boxes, uploads files, pays or submits. You review and submit.
>
> FROM A VIDEO
> Saw a "top 10 programs" TikTok, Reel or Short? Paste the link. Sparrow finds the programs it names, looks up each official site and adds them all.
>
> HOW TO CAPTURE
> • Double-tap backslash on any page (or pick Ctrl + Shift, or a double-tap of Ctrl, Shift, Alt or Command, in the menu)
> • Or press Alt+Shift+S, or click the toolbar button
> • "Open in Sparrow" jumps to your Sparrow tab if it's already open
>
> PRIVATE BY DESIGN
> • Sparrow reads a page only when you capture it. Typing a backslash in a text box never triggers it.
> • Contact details are removed before AI sees anything, and AI is optional.
> • Export or delete your data any time.
>
> Free with a Sparrow account at sparrow.college. Dark blue or light mode, on any device.

### Privacy tab answers

- **Single purpose:** Save the opportunity page the user is viewing to their Sparrow account, with its deadline and application questions.
- **Permission justifications:**
  - `storage`: keeps the user's Sparrow connection and their choice of capture key.
  - `activeTab` and `scripting`: when the user clicks the toolbar button or presses the shortcut on a page opened before Sparrow was installed, Sparrow adds its capture script to that one tab.
  - **Host permission and content script on all sites:** Sparrow listens for the user's shortcut (a double-tap of backslash) on whatever page they're viewing, and only then reads that page. It sends nothing until the user captures.
  - **Host permission for sparrow.college:** sends captures to the user's own Sparrow account.
- **Remote code:** No. All code is in the package.
- **Data usage:** check **Website content**, collected only when the user captures a page. Also check the three certifications: not sold, not used for unrelated purposes, not used for creditworthiness.
- **Privacy policy URL:** https://www.sparrow.college/privacy
- **Contact email** (in the developer account and listing): sparrowinq@gmail.com

### Screenshots (1280×800)

`node scripts/store-screenshots.mjs` (after `npm run build`) writes three of them to `release/`:
1. `store-1-opportunities.png`: the Opportunities list.
2. `store-2-opportunity.png`: an opportunity with its deadline, questions and a draft.
3. `store-3-answers.png`: the answer bank.
