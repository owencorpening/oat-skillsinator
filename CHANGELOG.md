# Changelog

## Unreleased

- **Change Agents…** shows the folder an agent reads when you install for all projects: Claude Code, GitHub Copilot, Cursor, Codex, Gemini CLI, Cline, Roo Code and OpenCode. Where a folder isn't certain, none is shown.
- The README's table of agents' folders is filled in for Cline and OpenCode, and for Windows. Windsurf's documentation doesn't list the folder the skills CLI installs to, so a skill installed for Windsurf for all projects may not be found there.
- **Skills: Suggest Skills for a Task…**, also the light bulb in the Skills view: type what you're about to do, and see which installed skills fit, best first, with the words that matched. Choose one for its Details, or copy its name for the chat. It only suggests, and it works on your computer without sending anything. Skills with nearly the same description are pointed out.
- Details has one summary of a skill: what was checked, what was found and what isn't known. Open a line to see the reason. New in it: whether `SKILL.md` is well formed, links to files that won't be there once installed, when the repository last changed, and the licence. Install counts are shown as popularity. There is no score, and a skill with nothing to look at isn't called safe.
- Opening Details for an installed skill no longer asks skills.sh for its audits. Open the audits line and choose **Ask skills.sh** to see them.
- Installing: a skill of the same name that is already there is named in the confirmation, because installing replaces it. When that install failed, it was reported as done; now it says it failed. Only a skill whose review finished can be installed.
- Removing a copy of a skill kept in a subfolder no longer removes the installed skill of the same name. For a skill that is a link, the confirmation says that only the link goes.
- Cancel now stops the install. Before, it went on in the background and the window waited for it.
- The review stops, and says so, when it can't read a file or folder. Before, a folder it couldn't read was left out without a word. It also no longer follows a link that leads out of the downloaded repository.
- When npx goes wrong: an install that was stopped or failed halfway, or that left the copy you had unchanged, is no longer reported as installed. Having no connection is named as the reason. A command that ignores being stopped is ended after 3 seconds, and very long output is cut in the log. For agents other than Claude Code, the message says that it is the skills CLI that reports the install.
- Error messages say what happened and what to do next, and passwords and keys are taken out of them and of the Skillsinator output.
- Windows: installing no longer runs an `npx.cmd` that the open project brings, only the one on your PATH. Cancel also ends what npx started, a missing Node.js is named as the reason, and a skill with long file paths can be downloaded.
- Windows: Claude Code's MCP servers for only this project are listed, and a skill is no longer listed twice when its folder is written in other letters (also macOS).
- The review names a script or program without a file ending as code even when nothing marks it as one, as on Windows. In a zip made on Windows for claude.ai, scripts that start with `#!` can be run.
- The tests now run on Windows and macOS too. The README says which agents' folders were checked there.
- The Skills view keeps up with the disk where it didn't: the first skill in a folder that had no skills folder yet, a skill whose whole folder is deleted, and MCP settings in a new folder now show without **Refresh**.
- Details: the keyboard focus stays on the button you're on when the audits arrive. Its tab has its icon in older VS Code versions too.

## 0.3.0

- A folded **MCP servers** group lists the servers set up for Claude Code, VS Code and Cursor, with the app, the file, and whether each runs on your computer or at a web address. It only reads the settings files and never shows passwords, keys or other values. Hidden when there are none; turn it off with `skillsinator.showMcpServers`.
- Checks a `SKILL.md` you're writing: underlines and the Problems panel while you edit, and **Skills: Check Skill Folder…** for a whole folder. Errors are what the Agent Skills specification requires; the rest is marked as advice. Turn it off with `skillsinator.checkSkills`.
- The review now lists lines that may try to steer the agent against you: telling it to ignore its instructions, hide something from you, send keys or private files somewhere, or act without asking, plus invisible characters, hidden HTML comments that give instructions and long encoded text. Details shows each line with its file, number and reason, and the install confirmation says how many there are. They are possible problems found by simple text patterns: none blocks an install, and finding none doesn't mean a skill is safe. Text files too big to check are named.
- With several folders open in one window, the Skills view shows a group for each folder that has skills, named after it (two folders with the same name also show where they are), and removing a skill acts on the folder it's listed under. Before, only the first folder's skills were listed. With one folder open, nothing changes.

## 0.2.1

- The project install button names the folder: **Install for my-app only**, and the confirmation says the same. With several folders open in one window, only **Install for all projects** is offered, with a note saying why; before, "this project" quietly meant the first folder.

## 0.2.0

- Package for claude.ai: in Details, or from the right-click menu on a skill or a search result. After the same review and a confirmation, it saves the skill as `<name>.zip` in Downloads, the skill's folder at the top and no version control files, for claude.ai's **Explore → Plugins → Add → Upload plugin**. It never overwrites a file: a name that's taken gets `-2`, `-3` and so on. The message after it notes when some parts may not run in claude.ai.

## 0.1.1

- README: install from the Visual Studio Marketplace or Open VSX, instead of building from the repo.

## 0.1.0

First release.

- Skills view in the Activity Bar: every agent's installed skills, grouped by "All projects" and "This project", then by source (one group per GitHub repo, then skills synced from your Claude account, then skills with no recorded source). Each skill shows the agents that read it, with tooltips and a mark for skills that run only when typed. Claude Code's skills appear at once; other agents' come from the skills CLI's own listing a moment later. Hidden folders such as `.trash` are skipped.
- Find Skills: live search of the skills.sh directory, with install counts and an "Installed" mark. The Show menu in the view's title bar switches between **Installed** and **Search Results**; clicking a result opens its Details.
- Details: reviews a skill's files before install (scripts, downloads, hooks, links, whether Claude starts it on its own), and shows the security audits skills.sh publishes for it, with the summary for any auditor that flags it. The download is deleted when the panel closes; nothing in it runs.
- Install for all projects or this project, after a confirmation that shows the exact command and names any auditor that flags the skill. **Change Agents…** in the confirmation picks which coding agents it installs for, from every agent the skills CLI supports; the choice is kept in the `skillsinator.installFor` setting (default: Claude Code). Progress in a notification, full log in the Skillsinator output.
- Remove, with a confirmation: through the skills CLI when it installed the skill, otherwise by moving the folder to the trash. A skill only other agents read is removed for all of them, and the confirmation names them.
- Works in Restricted Mode: browsing, searching, reviewing and installing for all projects still work; changing the project's skills needs a trusted folder.
- Icon, Activity Bar icon and mulberry Marketplace banner from the extension's brand kit.
