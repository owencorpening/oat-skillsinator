# The MCP servers group

Skillsinator lists the MCP servers in the settings files of three apps. It only reads the files: it starts no server, contacts none and changes nothing.

A server in the list is one that is written down in a file. It may still be switched off, waiting for your approval or not working; the list doesn't know.

## Which files

Read in each app's own docs on 2026-12-25.

| App | For | File | List in the file |
|---|---|---|---|
| Claude Code | all projects | `~/.claude.json` | `mcpServers` |
| Claude Code | one project, only you | `~/.claude.json` | `projects` → the folder → `mcpServers` |
| Claude Code, VS Code (Copilot) | one project | `.mcp.json` | `mcpServers` |
| VS Code (Copilot) | all projects | `~/.copilot/mcp-config.json` | `mcpServers` |
| VS Code | all projects | `mcp.json` in VS Code's `User` folder | `servers` |
| VS Code | one project | `.vscode/mcp.json` | `servers` |
| Cursor | all projects | `~/.cursor/mcp.json` | `mcpServers` |
| Cursor | one project | `.cursor/mcp.json` | `mcpServers` |

- **Claude Code:** [MCP installation scopes](https://code.claude.com/docs/en/mcp#mcp-installation-scopes). `CLAUDE_CONFIG_DIR` moves `.claude.json` too ([the .claude directory](https://code.claude.com/docs/en/claude-directory)).
- **VS Code:** [MCP configuration reference](https://code.visualstudio.com/docs/copilot/reference/mcp-configuration). VS Code now recommends the two Copilot files; the two `mcp.json` files belong to its older Local harness, which it says goes away in February 2027. `COPILOT_HOME` moves the Copilot file.
- **Cursor:** [Model Context Protocol](https://cursor.com/docs/mcp), "Configuration locations".

"One project" is the top of each folder you have open. The two environment variables count only if VS Code itself was started with them.

## Not listed

- Servers that come with a plugin or an extension, claude.ai connectors, and servers an organization sets.
- VS Code profiles other than the default one.
- Files in folders above or below the open folder.
- Other apps.

## What is shown, and what never is

These files often hold passwords and keys. Only this is taken from them:

- the server's name
- whether it runs on this computer or is at a web address
- the program's name (`npx`, not its path or arguments), or the address's host (`mcp.example.com`, not the rest)
- the names of its environment variables, never their values

Arguments, headers, sign-in settings and the rest of an address are left out everywhere: the list, tooltips, the output log and error messages. A name or part of a host that looks like a key is left out too, but that is a guess from its shape. A password used as a server's name could still show.

Clicking a server opens its settings file, which shows everything in it.

## Files with a problem

A file that isn't valid JSON, can't be read or is over 10 MB is skipped, and the rest still load. Comments and commas before a closing bracket are fine. The problem is noted at the end of the group, and in **Skills: Show Output**. With no servers at all the group is hidden, so then the note is only in the output.
