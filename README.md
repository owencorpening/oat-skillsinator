# OAT Skillsinator

Browse, review and install [Claude Code](https://claude.com/claude-code) skills from VS Code, without typing commands.

## What it does

- **See your skills.** The Skills view in the Activity Bar lists every installed skill, grouped by **All projects** (`~/.claude/skills`) and **This project** (`.claude/skills`), then by the repo each came from. Click one to open its `SKILL.md`; hover for what it does.
- **Find new ones.** Click the search icon (or run **Skills: Find Skills…**) and type what you want a skill for. Results come from the [skills.sh](https://skills.sh) directory, with install counts. Choose **Show results in the Skills view** to browse them in the side bar; the **Show** menu in the view's title bar switches between Installed and Search Results.
- **Review before you install.** Pick a result to open its Details. Skillsinator downloads the skill and tells you, in plain words, whether it has scripts, mentions downloads or installs, or uses hooks, and whether Claude can start it on its own. Nothing in the download runs, and it's deleted when you close Details.
- **Install with one confirmation.** Choose all projects or this project. A confirmation shows the exact command before anything runs.
- **Remove** from the right-click menu, again with a confirmation.

Start a new Claude Code session after installing, so the skill loads.

## Requirements

- Node.js (installing and removing run the [skills](https://www.npmjs.com/package/skills) CLI through `npx`).
- Git (for reviewing a skill before install).

## Privacy

Searching sends your search words to skills.sh. Reviewing downloads the skill's repository from GitHub. Installing runs the skills CLI, with its usage reporting turned off. Nothing else leaves your computer.

## Licence

MIT
