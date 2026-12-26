# Where each agent keeps its skills and settings

Checked against each agent's own documentation on 2026-12-25. "Not checked" means its documentation doesn't name the folder for that system, or names another one than the skills CLI uses. Skillsinator doesn't guess: it reads Claude Code's folders itself and asks the skills CLI (the version pinned in `src/cli.js`) about every other agent.

`~` is your home folder. On Windows that is `%USERPROFILE%`, usually `C:\Users\you`.

## Skills for all projects

| Agent | The skills CLI uses | macOS | Windows | Source |
|---|---|---|---|---|
| Claude Code | `~/.claude/skills` | documented | documented | [The .claude directory](https://code.claude.com/docs/en/claude-directory), [skills](https://code.claude.com/docs/en/skills) |
| Roo Code | `~/.roo/skills` | documented | documented | [Skills](https://roocodeinc.github.io/Roo-Code/features/skills/) |
| GitHub Copilot | `~/.copilot/skills` | documented | not checked | [About agent skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills) |
| Cursor | `~/.cursor/skills` | documented | not checked | [Skills](https://cursor.com/docs/skills) |
| Codex | `~/.agents/skills` | documented | not checked | [Skills](https://developers.openai.com/codex/skills) |
| Gemini CLI | `~/.gemini/skills` | documented | not checked | [Skills](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md) |
| Cline | `~/.agents/skills` | not checked | not checked | [Skills](https://docs.cline.bot/customization/skills) names `~/.cline/skills`, and `C:\Users\USERNAME\.cline\skills` on Windows |
| Windsurf | `~/.codeium/windsurf/skills` | not checked | not checked | [Customizations](https://docs.devin.ai/desktop/devin-local/customizations) names `~/.config/devin/skills` and `~/.agents/skills` |
| OpenCode | `opencode/skills` in the user's config folder | not checked | not checked | its documentation couldn't be opened |
| All others | – | not checked | not checked | not looked up |

`CLAUDE_CONFIG_DIR` moves Claude Code's folder. It counts only if VS Code itself was started with it.

A skill in a project is in a folder of that project, the same on every system.

## Settings files the MCP servers list reads

| App | File | macOS | Windows | Source |
|---|---|---|---|---|
| Claude Code | `~/.claude.json` | documented | `%USERPROFILE%`, as for `~/.claude` | [MCP](https://code.claude.com/docs/en/mcp), [settings](https://code.claude.com/docs/en/settings) |
| VS Code | `mcp.json` in its `User` folder | `~/Library/Application Support/Code/User` | `%APPDATA%\Code\User` | [Settings](https://code.visualstudio.com/docs/configure/settings) |
| VS Code (Copilot) | `~/.copilot/mcp-config.json` | documented | `C:\Users\you\.copilot` | [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference) |
| Cursor | `~/.cursor/mcp.json` | documented | not checked: "your home directory" | [MCP](https://cursor.com/docs/mcp) |

The `User` folder isn't worked out from this table: the editor tells the extension where it is, so it is also right for VSCodium, Cursor and portable copies.
