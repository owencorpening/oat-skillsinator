# Changelog

## Unreleased

- The Skills view lists every agent's skills, not only Claude Code's, and shows which agents read each one. Claude Code's skills appear at once; the rest come from the skills CLI's own listing a moment later (in a trusted folder for this project's). Removing a skill only other agents read removes it for all of them, and the confirmation names them.
- Details shows the security audits skills.sh publishes for a skill (one row per auditor, with the summary for any that flag it), and the install confirmation names any auditor that flags it. The skills CLI's own audit check stays off because usage reporting is off, so this is where the audits now appear.
- Describes itself as a tool for agent skills, not only Claude Code skills, in its description, README and brand images.
- Choose which coding agents a skill installs for: **Change Agents…** in the install confirmation opens a list of every agent the skills CLI supports. The choice is kept in the new `skillsinator.installFor` setting (default: Claude Code).
- New icon and Activity Bar icon from the extension's brand kit (an open book with a brass sparkle), and a mulberry Marketplace banner.
- Works in Restricted Mode: browsing, searching, reviewing and installing for all projects still work; changing the project's skills needs a trusted folder. Before this, the extension was turned off entirely in untrusted folders.
- The Skills view switches between **Installed** and **Search Results** from the Show menu in its title bar (the list you're on is greyed out). Find Skills fills Search Results; its first entry shows all results there, and clicking a result opens its Details.
- Installed skills are grouped by source under each scope: one group per GitHub repo, then skills synced from your Claude account, then skills with no recorded source.
- Hidden folders such as `.trash` are skipped, so deleted skills no longer show as installed.

## 0.1.0

- Skills view in the Activity Bar: installed skills grouped by "All projects" and "This project", with source repo, tooltips, and a mark for skills that run only when typed.
- Find Skills: live search of the skills.sh directory, with install counts and an "Installed" mark.
- Details: reviews a skill's files before install (scripts, downloads, hooks, links, whether Claude starts it on its own). The download is deleted when the panel closes; nothing in it runs.
- Install for all projects or this project, after a confirmation that shows the exact command. Progress in a notification, full log in the Skillsinator output.
- Remove, with a confirmation: through the skills CLI when it installed the skill, otherwise by moving the folder to the trash.
