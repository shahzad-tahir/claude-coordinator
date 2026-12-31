# Claude Coordinator

A Mac app (Electron, Preact, Claude Agent SDK) for tickets, pull requests and Claude chats.

- When someone wants to install, set up, rename or update the app, follow `SETUP.md`.
- `app.config.js` holds the name and the starting values. Nothing about a person, a company or a key belongs anywhere else in the code.
- `README.md` says what each folder and command is for, under "Work on the code".
- After a change, run `npm test`, and look at the screens with made-up data with `npm run dev`. `EMPTY=1 NO_LINEAR=1 npm run dev` shows them as after a new installation.
- Some tests of pictures use `sips`, which only a Mac has.
