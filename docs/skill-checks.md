# What Skillsinator checks in a SKILL.md

Each check is marked **Required** (the Agent Skills specification requires it) or **Advice** (recommended, or asked for by Claude's docs only). In the Problems panel, required ones are errors from "skill spec"; advice comes from "skill advice".

The checks look for mistakes that show in the text. A skill with no problems can still be a poor one, and your agent may be more or less strict than this.

VS Code has some checks of its own for skills. In version 1.149, it also reported a name with a wrong character, a name that doesn't match the folder, and a link to a missing file, so those three can show twice.

## Sources

Read on 2026-12-24.

- [spec]: [Agent Skills specification](https://agentskills.io/specification), and the source code of its [reference validator](https://github.com/agentskills/agentskills/tree/main/skills-ref) (read, not run)
- [overview]: Claude's docs, [Agent Skills overview](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/overview)
- [practices]: Claude's docs, [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices)
- [code]: Claude Code's docs, [Skills](https://code.claude.com/docs/en/skills)

## Frontmatter

### frontmatter-missing

**Required.** The file "must contain YAML frontmatter" [spec]. It has to start on line 1: otherwise Claude Code treats the whole file as the skill's content [code].

### frontmatter-unclosed

**Required.** The frontmatter ends with a line that has only `---`. The reference validator refuses a file without a closing `---` [spec].

### frontmatter-yaml

**Required.** It has to be valid YAML [spec]. If it isn't, Claude Code loads the skill with no fields set, so Claude can't match it by its description [code]. A common cause is a colon and a space inside a value:

```yaml
description: Charts: use when asked        # not valid
description: "Charts: use when asked"      # valid
```

## Name

### name-missing

**Required** by [spec] and [overview]. Claude Code uses the folder's name instead [code].

### name-length

**Required.** 1 to 64 characters [spec] [overview].

### name-characters

**Required.** Lowercase letters, numbers and hyphens [spec] [overview]. Letters outside a to z, such as é, pass here because the reference validator accepts them.

### name-hyphens

**Required.** No hyphen at the start or end, and no two in a row [spec].

### name-folder

**Required.** The name "must match the parent directory name" [spec]. This isn't checked for a skill at the top of a git repository, where the folder is called whatever the clone was called.

### name-reserved

**Advice.** Claude's docs say a name can't contain `anthropic` or `claude` [overview]. The specification has no such rule, and Anthropic's own `claude-api` skill breaks this one.

## Description

### description-missing

**Required.** It can't be empty [spec] [overview]. Claude Code uses the first line of the body that isn't empty instead [code].

### description-length

**Required.** Up to 1,024 characters [spec] [overview]. In its list of skills, Claude Code cuts it off at 1,536, counted together with `when_to_use` [code].

### description-when

**Advice.** It "should describe both what the skill does and when to use it" [spec]. This looks for English words such as "when", "if", "use for" or "asks", and only speaks up when there are none. It isn't checked when the skill has `when_to_use`, or when only you can start it (`disable-model-invocation: true`).

### description-tags

**Advice.** Claude's docs say a description can't contain XML tags [overview]. The specification has no such rule.

## Other fields

### compatibility-length

**Required.** If the field is there, 1 to 500 characters [spec].

## Body

### body-length

**Advice.** Keep it under 500 lines [spec] [practices] [code]. Flagged from 501.

### link-missing

**Advice.** Files are linked with paths relative to the skill's folder [spec]. A link to a file that isn't there is flagged. Links in code blocks, code spans and comments are left alone, and so are web addresses, absolute paths and placeholders such as `{name}.md`. A path written as plain text, without a link, isn't checked.

## Not checked, on purpose

- **Fields the specification doesn't list.** Its reference validator refuses them, but Claude Code documents many of its own, such as `when_to_use` and `hooks` [code].
- **The 5,000 token advice** [spec]. Counting tokens needs the model's own counter.
- **Writing style**, such as the third person [practices]. A text pattern can't judge it well.

## Tried on real skills

On 2026-12-24, on skills from 15 public repositories and on those installed on one computer:

| | Skills | Nothing found | With an error |
|---|---|---|---|
| Public | 756 | 686 | 14 |
| Installed | 151 | 118 | 1 |

The 15 with errors were each compared with the specification. In 14 the name doesn't match the folder, and 8 of those also have `::` in the name. The other has a description of 1,068 characters. An error here means "against the specification". Whether a given agent still loads the skill wasn't tested.
