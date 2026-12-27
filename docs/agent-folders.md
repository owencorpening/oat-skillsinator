# Where each agent keeps its skills and settings

Checked on 2026-12-27 against each agent's own documentation, and its public source code where the documentation doesn't say. "Not checked" means neither settles it. Skillsinator doesn't guess: it reads Claude Code's folders itself and asks the skills CLI (the version pinned in `src/cli.js`, 1.11.0 when this was checked) about every other agent. **Change Agents…** shows the folders settled here, from `skillsFolder` in `src/agents.js`.

`~` is your home folder. On Windows that is `%USERPROFILE%`, usually `C:\Users\you`.

## Skills for all projects

| Agent | The skills CLI uses | macOS | Windows | Source |
|---|---|---|---|---|
| Claude Code | `~/.claude/skills` | documented | documented | [The .claude directory](https://code.claude.com/docs/en/claude-directory), [skills](https://code.claude.com/docs/en/skills) |
| Roo Code | `~/.roo/skills` | documented | documented | [Skills](https://roocodeinc.github.io/Roo-Code/features/skills/) |
| GitHub Copilot | `~/.copilot/skills` | documented | documented for `~/.copilot`: `C:\Users\YOUR-USER\.copilot` | [About agent skills](https://docs.github.com/en/copilot/concepts/agents/about-agent-skills), [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference); VS Code's [list of skill folders](https://github.com/microsoft/vscode/blob/main/src/vs/workbench/contrib/chat/common/promptSyntax/config/promptFileLocations.ts) has it too |
| Cursor | `~/.cursor/skills` | documented | not checked: the docs name no Windows folder, and the source isn't public | [Skills](https://cursor.com/docs/skills), which now leads to docs.grok.com |
| Codex | `~/.agents/skills` | documented: `$HOME/.agents/skills` | source: the same in the user's home folder | [Skills](https://developers.openai.com/codex/skills), [host_roots.rs](https://github.com/openai/codex/blob/main/codex-rs/ext/skills/src/host_roots.rs) |
| Gemini CLI | `~/.gemini/skills` | documented | source: the same in the user's home folder | [Skills](https://github.com/google-gemini/gemini-cli/blob/main/docs/cli/skills.md), [storage.ts](https://github.com/google-gemini/gemini-cli/blob/main/packages/core/src/config/storage.ts) |
| Cline | `~/.agents/skills` | documented | source: the same in the user's home folder | [Config](https://github.com/cline/cline/blob/main/docs/getting-started/config.mdx): "Globally, it also reads … skills in `~/.agents/skills/`"; [skill-directories.ts](https://github.com/cline/cline/blob/main/apps/vscode/src/core/storage/skill-directories.ts). Its own folder is `~/.cline/skills`; it reads both |
| OpenCode | `~/.config/opencode/skills` | documented | source: `.config\opencode\skills` in the user's home folder, not `%APPDATA%` | [Skills](https://opencode.ai/docs/skills), [global-roots.ts](https://github.com/anomalyco/opencode/blob/dev/packages/util/src/global-roots.ts) |
| Windsurf, now Devin Desktop | `~/.codeium/windsurf/skills` | **sources disagree** | **sources disagree** | [Customizations](https://docs.devin.ai/desktop/devin-local/customizations) names `~/.config/devin/skills` and `~/.agents/skills` and doesn't mention the CLI's folder. The source isn't public |
| Devin for Terminal | `~/.config/devin/skills` | documented | not checked: the docs put `config.json` in `%APPDATA%\devin` on Windows, and don't say where skills go | [Customizations](https://docs.devin.ai/desktop/devin-local/customizations) |
| All others | – | not checked | not checked | not looked up |

**Windsurf:** a skill installed for it for all projects may not be found, because its documentation doesn't list that folder. Its documentation does list `~/.agents/skills`, where the skills CLI puts skills for Codex and Cline.

"Source" means the code was read, not that the agent was run on Windows. These variables move a folder: `XDG_CONFIG_HOME` (OpenCode; the CLI follows it), and `COPILOT_HOME`, `GEMINI_CLI_HOME` and `OPENCODE_CONFIG_DIR`, which the CLI doesn't follow. With one of those set, Skillsinator shows no folder.

Roo Code's repository was archived in 2026; its row is as checked on 2026-12-25.

`CLAUDE_CONFIG_DIR` moves Claude Code's folder. It counts only if VS Code itself was started with it.

A skill in a project is in a folder of that project, the same on every system.

## Settings files the MCP servers list reads

Checked on 2026-12-25; Cursor and Copilot again on 2026-12-27.

| App | File | macOS | Windows | Source |
|---|---|---|---|---|
| Claude Code | `~/.claude.json` | documented | `%USERPROFILE%`, as for `~/.claude` | [MCP](https://code.claude.com/docs/en/mcp), [settings](https://code.claude.com/docs/en/settings) |
| VS Code | `mcp.json` in its `User` folder | `~/Library/Application Support/Code/User` | `%APPDATA%\Code\User` | [Settings](https://code.visualstudio.com/docs/configure/settings) |
| VS Code (Copilot) | `~/.copilot/mcp-config.json` | documented | `C:\Users\you\.copilot` | [Copilot CLI configuration directory](https://docs.github.com/en/copilot/reference/copilot-cli-reference/cli-config-dir-reference) |
| Cursor | `~/.cursor/mcp.json` | documented | not checked: the docs only say "your home directory" | [MCP](https://cursor.com/docs/mcp) |

The `User` folder isn't worked out from this table: the editor tells the extension where it is, so it is also right for VSCodium, Cursor and portable copies.
