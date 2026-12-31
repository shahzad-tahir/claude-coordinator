// Everything that is yours to change, in one place. Your Claude fills this in with you: see SETUP.md.
// After a change, build the app again with "npm run package".
export default {
  // The name of the Mac app: in Applications, the menu bar, the side menu and the window.
  name: 'Claude Coordinator',
  // How macOS tells apps apart. Change it only when you build two copies for one Mac.
  bundleId: 'app.claude-coordinator.mac',

  // The values a new installation starts with. All of them can also be changed in the app, under Connections.
  // What was saved there wins over what is here. Never put a key or a token in this file.
  defaults: {
    org: '',            // GitHub organization or user whose repositories the app shows, such as 'acme'. Needed.
    projectsDir: '~/Projects', // the folder with your clones of those repositories
    branchPrefix: '',   // what new branch names start with, such as 'dana/'
    editor: 'Visual Studio Code',
    terminal: 'Terminal',
    reviewBot: '',      // GitHub login of a bot that reviews pull requests, without "[bot]". Optional.
    claudeProject: '',  // https://claude.ai/code/project/chan_... Optional.
    threadTask: '',     // trig_..., the scheduled task that starts threads in that project. Optional.
  },
};
