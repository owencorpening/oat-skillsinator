# The summary in Details

Details shows one list of facts about a skill. Each line opens to show the reason, and the files or lines behind it.

| Mark | Means |
|---|---|
| **!** | Something to look at. It isn't necessarily bad. |
| **–** | Checked, and nothing found. It isn't a sign that the skill is good. |
| **i** | A fact that is neither good nor bad. |
| **?** | Not known. It counts neither for nor against the skill. |

## The lines

| Line | Where it comes from | What it can't tell you |
|---|---|---|
| Skill format | The [skill checks](skill-checks.md) on `SKILL.md`. Breaking the specification is marked **!**, advice **i**. | Whether the skill does its job well |
| Links | Files `SKILL.md` links to that won't be there. Installing copies only the skill's folder, so a file elsewhere in the repository counts. Shown only when there are some. | Whether the skill needs them |
| Files that can run code | File names and permissions | What the code does |
| Commands that download, install or contact a website | Simple patterns, such as `curl`, `npx` and `npm install` | Whether it's an instruction, an example or a passing mention |
| Hooks | Simple patterns | Whether they're ever set up |
| Steering | [Text patterns](../README.md#possible-attempts-to-steer-the-agent), in English | Whether a line is harmless, or whether a careful attacker got past them |
| Security audits | skills.sh | Whether an audit was right |
| Repository last changed | The date of the newest commit in the download | When this skill changed: the repository may hold many |
| Licence | A licence file in the skill's folder, or the nearest one above it in the repository; otherwise what `SKILL.md` says | The terms. A few common licences are recognised by their wording |
| Popularity | The install count from skills.sh | Whether the skill is good or safe |
| How it starts | `disable-model-invocation` in `SKILL.md` | |

Text files too big to check, too many files, and links to other places on disk get a line of their own.

## Installed skills

The same summary, read from the copy on your computer, with nothing sent or fetched. That leaves more lines "not known":

- **Security audits:** open the line and choose **Ask skills.sh**. It sends the public repository and skill name.
- **Last changed:** an installed copy doesn't say. If the skills CLI recorded when it installed or updated the skill for all projects, the line gives that day.
- **Licence:** only the skill's own folder is read. A licence file above it would be your project's, not the skill's.
- **Popularity:** the count comes with a search result.

## Why there is no score

We tried the summary on 326 skills from 10 public repositories (Anthropic, Cloudflare, Expo, Matt Pocock, Remotion, Stripe, Superpowers, Supabase, Trail of Bits and Vercel) on 2026-12-25, leaving out the audits.

| Things to look at | Skills |
|---|---|
| 0 | 135 |
| 1 | 140 |
| 2 | 46 |
| 3 | 4 |
| 5 | 1 |

Any score made from these facts would mostly measure whether a skill has scripts and commands. Anthropic's `docx`, `pdf` and `xlsx` skills would rank below a one-paragraph prompt because they do more. Of the 249 things to look at, 193 were scripts or commands. The facts also say nothing about whether a skill works, which is what people would take a score to mean. Weights could be tuned until the order looked right, but we'd have no measurement behind them.

## What the trial changed

- Problems were worded for the skill's author ("Rename one of them"). They now say what a problem means for you.
- Four of Vercel's skills were marked as breaking the specification because their folder has another name in the repository. The skills CLI names the installed folder after the skill, so that is no longer reported for a download.
- Links to files outside the skill's folder looked fine, because the files are in the download. They won't be there after installing: 25 of the 326 skills have a link like that, or to a file that doesn't exist.
- "Mentions downloads or installs" was wrong for `curl` calls to a web API, so the line now says "download, install or contact a website".
