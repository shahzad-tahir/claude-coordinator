# Setup, for the Claude that builds this app

You are setting up a Mac app for the person you talk to. This file is your guide. Work through the steps in order, and tell the person in plain words what you do. Ask before you install anything on their Mac.

## Rules

- Never ask for a key, token or password in the chat, and never write one into a file. The person pastes keys into the app, under **Connections**.
- Don't change the code to make a step pass. If a step fails, show the message and find the cause.
- Change only `app.config.js`. Don't commit it or push anything unless the person asks.

## 1. Check the Mac

| Check | Good | If not |
| --- | --- | --- |
| `sw_vers -productVersion` | 13 or newer | The app doesn't run on older versions. Stop here. |
| `node -v` | 22 or newer | Offer to install it, for example with `brew install node`. |
| `sysctl -n hw.optional.arm64` and `node -p process.arch` | `1` and `arm64`, or an Intel Mac: an error or `0`, and `x64` | `1` with `x64` is an Intel Node on Apple silicon. See below. |
| `gh auth status` | Signed in with the account that sees their work | They run `gh auth login` themselves. |
| `git --version` | Any | `xcode-select --install` |

Claude Code is there already, because you run in it.

**An Intel Node on Apple silicon** builds a slower Intel app, and `npm run package` refuses it. Look for a Node made for this Mac first: `/opt/homebrew/bin/node -p process.arch`, or the versions of nvm, fnm or Volta. If there is none, offer to install one, for example from https://nodejs.org (choose arm64). Don't remove the Intel one, because other projects can depend on it. Put the folder of the right Node first in `PATH` for every command in step 4, and check that `node -p process.arch` prints `arm64`. If `npm install` already ran with the Intel Node, delete `node_modules` in this folder and run it again.

## 2. Ask the person

Ask these with the AskUserQuestion tool where it fits. Propose an answer you found yourself.

1. **What should the app be called?** The default is Claude Coordinator. It can be any name that works as a file name.
2. **Which GitHub organization or user holds the repositories?** Suggest from `gh api user --jq .login` and `gh api user/orgs --jq '.[].login'`. The app shows one.
3. **In which folder are the repositories cloned?** Look at the usual places, such as `~/Projects`, `~/Developer` and `~/code`. The clones must be directly in that folder, and their `origin` must be on GitHub.
4. **What do new branch names start with?** For example `dana/`. Empty is fine.
5. **Which editor and terminal do they use?** Use the names of the apps in Applications.

Only if they bring it up or say yes to "Do you use a Claude project or a review bot?":

6. The address of the Claude project, `https://claude.ai/code/project/chan_...`
7. The id of a scheduled task that starts threads in it, `trig_...`
8. The GitHub login of the review bot, without `[bot]`

## 3. Fill in `app.config.js`

Put the answers there. Leave what they don't use empty. If a second copy of the app should run on the same Mac, also change `bundleId`.

## 4. Build

```
npm install
npm test
npm run package
```

All tests should pass on a Mac. The last line of `npm run package` is the path of the finished app.

## 5. Install

If an app with that name is already in Applications, quit it first, and ask before you replace it. Then, with the path from step 4:

```
ditto "<path of the app>" "/Applications/<name>.app"
open "/Applications/<name>.app"
```

The app is signed for this Mac only. If macOS asks to allow notifications or access to the Keychain, the person allows it.

## 6. Connect

Tell the person what to do in the app, under **Connections**:

1. **Claude Code** and **GitHub** should say "Works". If not, the card says why.
2. **Linear**: open the link on the card, make a personal API key, paste it into the card and press Connect.
3. Only with a Claude project: open **Claude project** in the side menu and sign in once. To start threads with one press, open the scheduled task in Claude, press Edit, add a trigger with +, choose API, generate the token, and paste it into the card **New threads in the project**.

## 7. Check together

- **Pull requests** lists their open pull requests.
- **Live** lists their repositories under "Work folders on this Mac". If it is empty, the projects folder or the organization is wrong. Both can be changed under **Connections**.
- **Chats** lists the chats of the last 30 days.

Then you are done. Show them how to start: **Start a ticket**, top right.

## Later

- **Rename**: change `name` in `app.config.js`, then steps 4 and 5. Settings stay. The Linear key and the token must be pasted again, because macOS ties them to the name. Ask before you delete the app with the old name.
- **Update**: `git pull`, then steps 4 and 5. If `git pull` complains about `app.config.js`, run `git stash`, `git pull` and `git stash pop`.
- **Remove**: delete the app and, only if the person wants to lose their settings and proof files, `~/Library/Application Support/Claude Coordinator`.
