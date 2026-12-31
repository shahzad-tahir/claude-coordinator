# Claude Coordinator

A Mac app that shows your tickets, pull requests, Linear comments and Claude chats in one place. You see what needs you, answer it, and start, follow and check work without switching between apps.

It runs only on your Mac. It talks to GitHub, Linear and Claude with your own accounts, and to nothing else. There is no server and nothing to sign up for.

There is no download. **Your own Claude builds the app for you** from this repository, and you choose its name.

![The dashboard](docs/screenshots/dashboard.png)

All pictures here show made-up data.

## Get started

1. Open Terminal and run `claude`. You need [Claude Code](https://code.claude.com/docs/en/overview).
2. Paste this:

   ```
   Clone https://github.com/shahzad-tahir/claude-coordinator into ~/Projects/claude-coordinator, read SETUP.md there, and set the app up with me.
   ```

3. Claude checks your Mac, asks a few questions (the name of the app, your GitHub organization, your projects folder), builds the app and puts it in Applications.
4. Open the app, go to **Connections**, and paste your Linear key there. Don't paste it into the chat.

Do you prefer to do it yourself? See [Set it up by hand](#set-it-up-by-hand).

## What you need

| | Needed? | What for |
| --- | --- | --- |
| A Mac with macOS 13 or newer | Yes | It was built and tested on Apple silicon with macOS 27. |
| [Node](https://nodejs.org) 22 or newer | Yes | To build the app. On Apple silicon it must be the arm64 version: `node -p process.arch` prints `arm64`. |
| [Claude Code](https://code.claude.com/docs/en/overview), signed in | Yes | Runs the chats on your own Claude plan. |
| [GitHub command line tool](https://cli.github.com), signed in | Yes | Reads your pull requests, and does what you confirm. |
| Your repositories, cloned into one folder | Yes | Each ticket gets its own work folder next to them. |
| [Linear](https://linear.app) account | Recommended | Ticket titles, status, due dates and comments. |
| A Claude project at claude.ai/code | Optional | Shows your cloud threads in the app and starts new ones. |
| A bot that reviews pull requests | Optional | Fills the "Bot review" step on the board. |

## Connections

```mermaid
flowchart LR
  subgraph Mac["Your Mac"]
    App["Claude Coordinator"]
    CC["Claude Code"]
    GH["gh, the GitHub tool"]
    Files["Your repositories<br>and work folders"]
    Key["Keychain"]
  end
  App -- "starts and reads chats" --> CC
  CC -- "works in" --> Files
  App -- "makes a folder per ticket" --> Files
  App -- "asks for your sign-in" --> GH
  App -- "encrypts keys with" --> Key
  CC --> Claude["Claude<br>your own plan"]
  App -- "pull requests, reviews, merges" --> GitHub["GitHub"]
  App -- "tickets, status, comments" --> Linear["Linear"]
  App -. "optional" .-> Project["Claude project<br>threads in the cloud"]
```

| Connection | How you connect it | Where the key is |
| --- | --- | --- |
| **Claude Code** | Run `claude` once in Terminal and sign in. | Claude Code keeps it. The app never sees it. |
| **GitHub** | Run `gh auth login` in Terminal. Then set your organization or user name in `app.config.js`, or under **Connections**. | `gh` keeps it. The app asks `gh` for it and doesn't store it. |
| **Linear** | Make a [personal API key](https://linear.app/settings/account/security) and paste it under **Connections**. | Encrypted on your Mac with a key in your Keychain. Only sent to Linear. |
| **Claude project** (optional) | Paste the address of your project under **Connections**, and sign in once on Claude's own page in the app. | In the app's own browser profile. |
| **New threads in the project** (optional) | Make a scheduled task in the project, write its id (`trig_...`) under **Connections**, add an API trigger to the task, and paste its token. | Encrypted, like the Linear key. Only sent to Anthropic. |

![The Connections screen](docs/screenshots/connections.png)

Without Linear, tickets come from the names in your branches, pull requests and chats, such as `ABC-123`.

## Give the app your own name

The name is one line in [`app.config.js`](app.config.js):

```js
name: 'Claude Coordinator',
```

Change it, run `npm run package`, and copy the app from `out/` to Applications. Or ask your Claude: "Rename the app to Mission Control and build it again."

The new name shows in Applications, the menu bar, the side menu and the window, and Claude's chats hear it too. Your settings, answers and proof files stay. macOS ties saved keys to the name of an app, so after a rename you paste the Linear key again, and sign in to the Claude page again if you use it. Delete the app with the old name yourself.

To use your own icon, replace `build/icon.icns`.

## What it does

| Screen | What you find there |
| --- | --- |
| **Dashboard** | The first page. Everything that needs you in one list, grouped by what it holds up, with the longest wait first. Beside it: running chats, due dates, tickets by stage and the last events of today. |
| **Needs you** | Open questions from chats and from GitHub, pull requests that ask for your review, and Linear comments that wait for your reply. A comment comes with its ticket's details and every earlier comment, so you can answer without opening Linear. |
| **Board** | Every ticket on its way through seven steps: started, PR open, checks, bot review, human review, merged, verified. It warns when Linear is behind or ahead. |
| **Ticket** | Work done, proof (screenshots or test results), files made for the ticket, its pull requests, and its chat. |
| **Live** | What Claude is doing right now, step by step, and all work folders on the Mac. |
| **Chats** | Every chat on this Mac from the last 30 days, grouped by day, ticket, source or status, with the times it was active. |
| **Pull requests** | Open PRs you made or are asked to review, with filters, conversation, commits, checks and files. Texts look as on GitHub. Approve, comment, ask for changes, or merge. |
| **History** | What happened, day by day. |
| **Claude project** | Claude's own page of your project, with every thread, also the ones that run in the cloud. |
| **Connections** | GitHub, Linear, Claude, your folders and apps, and the default model, effort and mode. |

There is also a coordinator chat that knows the whole board, a list in the menu bar, and Mac notifications. You choose the Claude model and effort for each chat.

Drag the edge of the side menu or of the right panel to change its width. The app remembers it. A double-click brings back the standard width, and the arrow keys work too.

![The Needs you screen](docs/screenshots/needs-you.png)
![Every chat, by day](docs/screenshots/chats.png)
![A comment with its ticket and the earlier comments](docs/screenshots/comments.png)
![The board](docs/screenshots/board.png)
![A ticket with its chat](docs/screenshots/ticket-and-chat.png)
![Pull requests](docs/screenshots/pull-requests.png)

## Set it up by hand

```
gh auth login
git clone https://github.com/shahzad-tahir/claude-coordinator ~/Projects/claude-coordinator
cd ~/Projects/claude-coordinator
npm install
```

Open `app.config.js` and set `name`, `org` and `projectsDir`. Then:

```
npm run package
```

The app is then in `out/`. Copy it to Applications and open it. It is signed for your Mac only, so build it on each Mac instead of sending it to someone.

Everything in `app.config.js` except the name can also be changed later under **Connections**. What you save there wins.

To update, run `git pull`, `npm install` and `npm run package`, and copy the app again.

## Which chats it shows

| Chat | Read | Write |
| --- | --- | --- |
| Started in the app | Yes | Yes |
| Started in Claude Code on this Mac | Yes | Yes, it continues the same chat. Don't write to it in Claude at the same time. |
| Run on this Mac by a Claude project | Yes | Answer it under **Thread**, on Claude's own page. A message in the chat itself is copied, and its thread opens for you to paste it. When new work runs on this Mac, it starts a new chat in the app that knows what was said. |
| Run in the cloud by a Claude project | No | Answer it under **Claude project**, on Claude's own page. |

### Answer a Claude project

1. Open the question under **Needs you** and press **Answer here**. The exact thread opens beside it.
2. The first time, sign in on Claude's page. The app keeps that sign-in in its own profile. If Google refuses to sign in inside an app, use the email option. A company sign-in page (SSO) opens in the browser and doesn't work here.
3. Answer in the thread. The question leaves **Needs you** when the chat on this Mac gets your answer.

**Open in the Claude app** opens the same thread there. If you run two copies of the Claude app, set the right one under Connections, in **Claude app**.

The app never reads Claude's page or its cookies, and never types or presses anything in it. **Connections** has a button to sign out.

### Find a chat

A chat belongs to a ticket when its title, folder or first messages name it, when you asked it about a pull request of that ticket, or when you talk about that ticket most. The branch counts only when nothing else does. **Move to another ticket** at the top of a chat changes it, and that choice stays.

The page of a ticket lists all its chats, newest first, and also the threads you started in the project. Chats that only name the ticket are folded under **Also mentions**.

The search under **Chats** also looks in the messages. The list has the chats of the last 30 days, and every older chat you used in the app. A chat without a ticket is only listed there, and the app only reads it.

Runs that nobody talks in are hidden: helpers of another chat, programs that use Claude Code, and tests of this app. The app decides this by what the chat file says about who started it. A line at the end of the list says how many there are and shows them.

Chats stop while the Mac sleeps.

A chat counts as active on every day it has messages. The app takes the times from the messages themselves. The active time leaves out breaks of more than 10 minutes.

### Start work in the Claude project

This part is optional. Without a Claude project, all work runs in chats on your Mac.

With one, new work starts as a thread in your Claude project, wherever you begin it: a ticket, a comment, a question about a pull request, a review, or the coordinator. A window asks first where the work runs. Choose **This Mac** there for a chat on this Mac, and the app keeps that choice. Messages to a chat on this Mac still go to that chat.

A thread also runs when the Mac is off, and you follow it in Claude on every device. The window shows the exact text that is sent. Known forms of keys are taken out of it. **Move to the project** in a chat proposes a text with what you asked and where the work stands.

- **With a token**, the app starts a run of your scheduled task through [Anthropic's API](https://code.claude.com/docs/en/routines). Open the task in Claude, press Edit, add an API trigger, generate the token, and paste it under **Connections**. It is stored encrypted and only sent to Anthropic. The API can't undo a start and doesn't say what the run does. When it isn't clear if a run started, the app says so and never tries again by itself.
- **Without a token**, the app copies the text and opens the project. You paste it and press Return. A question you answered this way comes back the next day, because the app can't see if you pasted it.

The text can't approve a push, a merge or a message to others.

### Send screenshots and files

Wherever you write to Claude, you can paste a screenshot with Cmd+V, drop files, or press the paperclip. This also works in the start dialog and in your own answer to a question. A message can be only a picture.

| What | How Claude gets it |
| --- | --- |
| PNG, JPEG, GIF, WebP | As a picture. One longer than 2,576 pixels is made smaller, because Claude does that anyway. |
| HEIC, TIFF | As a picture, after turning it into JPEG or PNG. |
| PDF up to 100 pages and 20 MB | As a document. |
| Longer PDFs and all other files | As a copy that only this chat may open. |

A file can be up to 50 MB, and one message takes 20 files. Videos, sound and folders are refused. The coordinator can't open files, so it takes pictures, PDFs and text files up to 200 KB. Linear replies and GitHub reviews take only text.

### Choose how a chat asks for permission

The line below the message box shows the model, the effort and the mode of a chat. Press it to change them. The modes are the ones of Claude Code:

| Mode | What Claude does |
|---|---|
| Manual | Asks before it changes a file or runs a command. |
| Accept edits | Changes files by itself, asks before most commands. New chats start with this. |
| Plan | Reads and makes a plan, changes nothing. The plan comes to you as a question. |
| Auto | A second check by Claude decides about each step, and asks you when it is unsure. |
| Don't ask | Never asks. It refuses what is not allowed already. |
| Bypass permissions | Runs everything without asking. You confirm it once in each chat, and it cannot be the default. |

Shift+Tab in the message box switches between the first four. A change works at once, only Bypass permissions starts with your next message. "Connections" has the mode for new chats.

The rules below hold in every mode. What needs your OK waits for you in the app, also in Auto and Bypass permissions. In Don't ask it is refused.

If Claude Code runs a chat in another mode than you chose, the chat says so. This happens to Accept edits and Bypass permissions when a Claude Remote Control session opened the app: Claude Code limits those chats. Quit the app and open it yourself to use them.

## Rules the app enforces

- A chat can't merge. The Merge button works only when a person approved the pull request, the checks passed and nothing conflicts, and it asks you to confirm. Bots don't count as a person.
- A chat asks before it pushes, opens or changes a pull request, writes in Linear or Slack, deletes work, or runs something that can reach production.
- Commits, pull requests and comments with Claude credit are blocked.
- Comments, reviews, status changes and merges that you make in the app show you the text first.

They are in `src/core/rules.js` and `src/core/merge.js`. They read the command a chat wants to run, so they stop mistakes. They are not a security boundary: a command hidden inside a script can get past them. Keep branch protection on in GitHub.

## Where your data is

`~/Library/Application Support/Claude Coordinator` holds your settings, answers, proof files, copies of files you sent to chats, the encrypted Linear key and task token, and an index of your chats: when each one was active, which tickets it names, and its words for the search. Only your user can read it, and a chat leaves the index when its file is gone. The copies are removed when a chat is older than 30 days. Pictures you send are kept by Claude Code in its own chat files. None of it is in this repository. The app doesn't store your GitHub login: it asks `gh` for it. Pictures in Linear tickets are loaded with your key by the app itself, and the key goes only to Linear.

## Work on the code

| Folder | What it holds |
| --- | --- |
| `src/core` | Reads GitHub, Linear, work folders and Claude chats, and does what you ask. No screens. |
| `src/main` | The Mac window, menu bar, notifications and key storage. |
| `src/renderer/screens` | The approved design, as templates. |
| `src/renderer/view` | Fills the templates with data. |
| `scripts` | Compiles the templates, builds and packages the app. |
| `test` | Tests, and a made-up GitHub, Linear and Claude in `test/fake.mjs`. |
| `dev` | Tools to look at the app and test it with real chats. |

It uses Electron, Preact and the Claude Agent SDK.

| Command | What it does |
| --- | --- |
| `npm run dev` | Shows the screens in a browser with made-up data. |
| `npm test` | Runs the tests. They need no network. |
| `npm start` | Builds and starts the app without packaging it. |
| `node dev/real-chat.mjs` | Tests real Claude chats in a throwaway folder. Uses a little of your Claude plan. |
| `node dev/real-modes.mjs` | Tests every mode with real Claude in throwaway folders. Add `all allow` to allow the push to the local test remote. |
| `node dev/shots.mjs <folder>` | Takes pictures of the running app. Start it with `--remote-debugging-port=9333` first. |

Set `COORDINATOR_DATA=<folder>` to start the app with separate settings, for example for a test.

`npm run package` signs the app for this Mac only. To use your own certificate, set `COORDINATOR_SIGN` to its name.

## Known limits

- Claude has no official way for another app to answer a project. So the app shows Claude's own page, and you press or write the answer there. Questions of cloud chats don't show up in Needs you.
- The link that opens a thread in the Claude app isn't documented by Anthropic, so an update of the Claude app can break it. **Answer here** doesn't depend on it.
- The list of a project's chats comes from files that Claude Code writes. Anthropic doesn't document that format, so an update of Claude Code can break this part.
- Videos and other files in a Linear ticket show as links. Pictures show directly.
- Tickets come from Linear. Other trackers don't work yet, but names such as `ABC-123` in branches and pull requests do. The part before the dash can have 2 to 5 letters.
- The app shows one GitHub organization or user at a time.
- Merge needs the approval of another person on GitHub, so you can't merge in the app when you work alone in a repository.
- There is no phone version.

## License

[MIT](LICENSE). This is a community project. It is not made or endorsed by Anthropic, GitHub or Linear.
