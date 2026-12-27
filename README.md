<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/owencorpening/oat-skillsinator/main/brand/banner/skillsinator-readme-1280x320-dark.png">
  <img src="https://raw.githubusercontent.com/owencorpening/oat-skillsinator/main/brand/banner/skillsinator-readme-1280x320.png" alt="Skillsinator: Browse, review and install agent skills, without typing commands." width="100%">
</picture>

# Skillsinator

[![tests](https://img.shields.io/github/actions/workflow/status/owencorpening/oat-skillsinator/ci.yml?label=tests)](https://github.com/owencorpening/oat-skillsinator/actions/workflows/ci.yml) [![license](https://img.shields.io/github/license/owencorpening/oat-skillsinator)](https://github.com/owencorpening/oat-skillsinator/blob/main/LICENSE) [![status](https://img.shields.io/badge/status-early-lightgrey)](https://github.com/owencorpening/oat-skillsinator)

Browse, review and install agent skills from VS Code, without typing commands: for [Claude Code](https://claude.com/claude-code), GitHub Copilot, Cursor, Codex and the other agents the skills CLI supports.

## What it does

![The Skills view lists installed skills by scope and by the repo they came from](https://raw.githubusercontent.com/owencorpening/oat-skillsinator/main/images/screenshot-installed.png)

- **See your skills, for every agent.** The Skills view in the Activity Bar lists every installed skill, grouped by **All projects** and **This project**, then by the repo each came from. With several folders open in one window, each folder that has skills gets its own group, named after the folder. Next to each skill are the agents that read it, such as Claude Code, Cursor or Codex; hover for the full list and what the skill does. Click one to open its `SKILL.md`.
- **Find new ones.** Click the search icon (or run **Skills: Find Skills…**) and type what you want a skill for. Results come from the [skills.sh](https://skills.sh) directory, with install counts. Choose **Show results in the Skills view** to browse them in the side bar; the **Show** menu in the view's title bar switches between Installed and Search Results.
- **See which of your skills fit a task.** Click the light bulb (or run **Skills: Suggest Skills for a Task…**) and type what you're about to do. It lists the installed skills that fit, best first, with the words that matched. Choose one for its Details, or copy its name for the chat. It only suggests: nothing is turned on, installed or run, and nothing is sent. If nothing fits, you can search skills.sh with the same words. It also points out skills with nearly the same description, which an agent can mix up. [How it matches, and how often it's right](https://github.com/owencorpening/oat-skillsinator/blob/main/docs/suggestions.md).
- **Review before you install.** Pick a result to open its Details. Skillsinator downloads the skill and sums it up in one list of facts ([more](#the-summary)): scripts, download commands, hooks, broken links, security audits, licence, and lines that may try to steer the agent against you. Open any line to see the reason. Nothing in the download runs, and it's deleted when you close Details.
- **Install with one confirmation.** Choose all projects, or only the folder you have open (the button names it, for example **Install for my-app only**). With several folders open in one window, skills install for all projects; to install into one, open just that folder. A confirmation shows the exact command before anything runs.
- **Install for other agents too.** Skills install for Claude Code unless you choose otherwise. In the install confirmation, **Change Agents…** lists every agent the skills CLI supports (GitHub Copilot, Cursor, Codex, Gemini CLI, Windsurf and more); tick one or more. For all projects, it shows the folder an agent reads where that is known for certain. Your choice is kept in the `skillsinator.installFor` setting.
- **Check a skill you're writing.** Open a `SKILL.md` and mistakes are underlined as you type and listed in the Problems panel, each with how to fix it ([what it checks](#check-a-skill-youre-writing)).
- **See your MCP servers.** A folded **MCP servers** group lists the servers set up for Claude Code, VS Code and Cursor: which app and file each comes from, and whether it runs on your computer or at a web address ([more](#mcp-servers)).
- **Remove** from the right-click menu, again with a confirmation.

Start a new session of your agent after installing, so the skill loads.

![Find Skills searches skills.sh as you type](https://raw.githubusercontent.com/owencorpening/oat-skillsinator/main/images/screenshot-find.png)

![Details reviews a skill's files before you install it](https://raw.githubusercontent.com/owencorpening/oat-skillsinator/main/images/screenshot-details.png)

## The summary

Details shows what was checked in a skill, what was found and what isn't known:

- whether `SKILL.md` is well formed, and links to files that won't be there once it's installed
- files that can run code, commands that download, install or contact a website, and hooks
- [lines that may try to steer the agent](#possible-attempts-to-steer-the-agent)
- the security audits skills.sh publishes, and who flagged the skill
- when its repository last changed, and its licence
- how many people installed it, as popularity and not as quality

There is no score. These facts can't tell you whether a skill works well, and a skill with nothing to look at isn't called safe. A missing fact says "not known" and counts neither way.

Installed skills get the same summary from the copy on your computer, with no network request. To see the audits for one, open that line and choose **Ask skills.sh**. Where each fact comes from, and why there's no score: [docs/skill-summary.md](https://github.com/owencorpening/oat-skillsinator/blob/main/docs/skill-summary.md).

## Possible attempts to steer the agent

A skill is text your agent follows, so the text itself can be the problem. The review lists lines that:

- tell the agent to ignore earlier or system instructions
- tell it to keep something from you
- mention sending keys, passwords or private files somewhere
- tell it to act without asking you
- have characters you can't see (zero-width, text direction and tag characters), or an HTML comment that gives instructions
- have a long run of encoded text

Each comes with its file, line number and reason, with invisible characters written out. The install confirmation says how many there are.

These are simple text patterns in English, not a judgement. Many matches are harmless: plenty of good skills say "run it without asking" about something safe. A skill about security may quote an attack to teach the agent about it; it's still listed, and the reason says when the text is in quotation marks. A careful attacker can word things so that nothing matches, so **no matches doesn't mean a skill is safe**. Nothing here blocks an install.

## Check a skill you're writing

An agent doesn't tell you that a skill is badly formed; it may just never use it. Skillsinator checks each `SKILL.md` you open for:

- **Errors, against the [Agent Skills specification](https://agentskills.io/specification):** missing or unreadable frontmatter, a name that breaks the rules or doesn't match its folder, and a missing or too long description.
- **Advice:** a description that doesn't say when to use the skill, links to files that aren't there, a body over 500 lines, and names or descriptions that Claude's docs don't allow.

To check a whole skill, or a folder of them, right-click it in the Explorer or the Skills view and choose **Check Skill Folder…**, or run **Skills: Check Skill Folder…**.

The checks only read: they never change a file, run anything or send anything. Turn off the checks on open files with the `skillsinator.checkSkills` setting; the command still works. Recent VS Code versions have a few checks of their own for skills, so you may see a problem twice; Skillsinator's say "skill spec" or "skill advice". Every rule, its source and what isn't checked: [docs/skill-checks.md](https://github.com/owencorpening/oat-skillsinator/blob/main/docs/skill-checks.md).

## MCP servers

The **MCP servers** group only shows what is in the settings files of Claude Code, VS Code and Cursor, for you and for the open project. It starts, contacts and changes nothing, and it doesn't know whether a server works or is switched on.

Those files can hold passwords and keys. The list shows a server's name, its program or web host, and the names of its environment variables. Values, arguments, headers and full addresses are never shown. Clicking a server opens its settings file, where they are visible.

The group is hidden when there are no servers. To turn it off, use the `skillsinator.showMcpServers` setting. Which files are read, and what isn't listed: [docs/mcp-servers.md](https://github.com/owencorpening/oat-skillsinator/blob/main/docs/mcp-servers.md).

## For claude.ai users

claude.ai can't be installed into from outside, but it takes a skill as a zip. **Package for claude.ai** (in Details, or right-click a skill or a search result) reviews the skill the same way as Install, asks first, then saves `<name>.zip` to your Downloads folder, with the skill's folder at the top of the zip and no version control files. If a zip of that name is already there, it saves `<name>-2.zip` and so on; it never overwrites a file.

Then, in claude.ai, open **Explore** in the sidebar, choose the **Plugins** tab, click **Add**, choose **Upload plugin**, and pick the zip. Skills with scripts, or that download programs, may only partly work in claude.ai; the message after packaging says so.

## Restricted Mode

In a folder you haven't trusted, you can still see your MCP servers, and browse, search, review and install skills for all projects. Installing or removing this project's skills waits until you trust the folder, because it runs the skills CLI inside the project.

## Install

- **VS Code:** [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=owencorpening.oat-skillsinator), or search for "OAT Skillsinator" in the Extensions view.
- **VSCodium, Cursor, Windsurf and other editors that use Open VSX:** [Open VSX](https://open-vsx.org/extension/owencorpening/oat-skillsinator).
- **From the command line:** `code --install-extension owencorpening.oat-skillsinator`

## Requirements

- Node.js (installing, removing and listing other agents' skills run the [skills](https://www.npmjs.com/package/skills) CLI through `npx`; without it, the Skills view lists Claude Code's skills only).
- Git (for reviewing a skill before install).

## Windows and macOS

The tests run on Windows, macOS and Linux for every change. On Linux, some also run in a real VS Code, the oldest supported version and the current one: `npm run test:vscode`, with nothing from your own VS Code or skills (the oldest needs `xvfb`). Skillsinator reads Claude Code's folders itself; for every other agent, the skills CLI decides where a skill goes. Compared with each agent's own documentation or source code (skills for all projects):

| Agent | macOS | Windows |
|---|---|---|
| Claude Code | `~/.claude/skills` | `%USERPROFILE%\.claude\skills` |
| Roo Code | `~/.roo/skills` | `%USERPROFILE%\.roo\skills` |
| GitHub Copilot | `~/.copilot/skills` | `%USERPROFILE%\.copilot\skills` |
| Gemini CLI | `~/.gemini/skills` | `%USERPROFILE%\.gemini\skills` |
| Codex, Cline | `~/.agents/skills` | `%USERPROFILE%\.agents\skills` |
| OpenCode | `~/.config/opencode/skills` | `%USERPROFILE%\.config\opencode\skills` |
| Cursor | `~/.cursor/skills` | not checked: its docs don't name a Windows folder |
| Windsurf (now Devin Desktop) | sources disagree: the skills CLI uses `~/.codeium/windsurf/skills`, which its docs don't list | the same |
| All others | not checked | not checked |

The links, and the settings files behind the MCP servers list: [docs/agent-folders.md](https://github.com/owencorpening/oat-skillsinator/blob/main/docs/agent-folders.md).

## Privacy

Searching sends your search words to skills.sh. Suggesting skills for a task sends nothing, unless you then choose to search. Reviewing a search result downloads the skill's repository from GitHub, and asks skills.sh for its security audits of that skill (sending the public repo and skill name). Opening Details for an installed skill sends nothing, unless you choose **Ask skills.sh** there. Installing, and listing other agents' skills, run the skills CLI on your computer, with its usage reporting turned off. Package for claude.ai only writes a zip to your Downloads folder; you upload it yourself. The MCP servers group reads settings files on your computer and sends nothing. Nothing else leaves your computer.

## Licence

MIT. Brand art in `brand/` is not covered by this licence; see `brand/license.txt`.

---

<sub>**AN OAT TOOL** from [Owen's Applied Thinking](https://owensappliedthinking.com/): *Where reasoning meets the real world.*</sub>
