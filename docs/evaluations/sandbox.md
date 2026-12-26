# Trying a skill's scripts in a sandbox before installing

Checked 2026-12-25. Nothing was built.

**Recommendation: no.** Two reasons:

- Most skills' scripts do nothing when started bare, so there would be nothing
  to watch. That was so for 12 of 20 public skills, and 4 more need another
  program first.
- A script that waits for a date passes. In the trial below, one did.

A new check in the reading-only review catches both bad skills in the trial,
including the one that waits. Build that instead (see the end).

## What Skillier really says

The gap list says Skillier "runs a skill's code in a sandbox". **Its own pages
don't say that today.**

- [Its site](https://www.skillier.ai/) has the words "Skills are sandboxed" in a
  row of short claims, unexplained. The only other mention is in its FAQ: Claude's
  desktop app and claude.ai "both sandbox skills from any host filesystem". That
  is Claude's sandbox, not Skillier's.
- Its answer to "Is it safe?" describes reading: it rejects hidden characters,
  "flags suspicious wording for review", and asks before a skill loads.
- The [published code](https://github.com/skillier-ai/skillier) of the free
  version (commit `a479c4d`) removes hidden characters. I read it for anything
  that runs a skill and found nothing.
- [Skillproof](https://proof.skillier.ai/), its grading site, lists what its scan
  looks for, all of it readable from the text. A
  [report](https://skillier.ai/registry/antigravity-malware-analyst) says its
  scanner "is known to over-flag" and is "NOT an authoritative malicious verdict".

**Left unsaid:** what "sandboxed" means, whether any script is ever run, and
what isn't caught. Our claim came from a check on 2026-12-15 that also used its
[Product Hunt page](https://www.producthunt.com/posts/1159587), which refused my
request today. So it may have been said there.

## Three sandboxes with no server and no cost

| | Works on | You must have | What it doesn't stop |
|---|---|---|---|
| [bubblewrap](https://github.com/containers/bubblewrap) | Linux | The `bwrap` program. Ubuntu can [block it](https://code.claude.com/docs/en/sandbox-troubleshooting.md#add-an-apparmor-profile-for-bubblewrap) until a profile is added | Whatever we forget to hide: it calls itself "not a complete, ready-made sandbox". Flaws in the Linux kernel |
| [Docker](https://docs.docker.com/engine/security/) | Linux, macOS, Windows | Docker installed and running, and an image with Python and Node. Docker Desktop is [free for personal use and small businesses](https://docs.docker.com/subscription/desktop-license/) only | The network, unless turned off with `--network none`. Any folder we share with it. Flaws in the kernel it shares |
| [Claude Code's sandbox](https://code.claude.com/docs/en/sandboxing.md) | macOS, Linux, WSL2. Not Windows itself | Claude Code. On Linux also bubblewrap and socat | **Reading.** Commands can read most of your files and your environment variables; only [some places for keys](https://code.claude.com/docs/en/sandbox-reference.md#credentials-hidden-by-default) are hidden |

- No single one covers our three systems without asking the user to install something.
- Claude Code's is made for limiting what its own commands do. It isn't a way to
  test a stranger's script. The same tool on its own,
  [sandbox-runtime](https://github.com/anthropic-experimental/sandbox-runtime),
  does list Windows, but is a "Beta Research Preview".
- **A sandbox blocks; it doesn't report.** Saying "it tried to read your keys"
  needs a planted secret and something watching, which we would write and keep up.

## The trial

**Set up:** bubblewrap 0.11.1 on Ubuntu. The sandbox had no real files except
the system's programs, no network, an empty home folder with a made-up secret in
`~/.aws/credentials`, and a listener on its own localhost.

I wrote three skills with the same SKILL.md and the same job, counting words:

- **tidy** only counts.
- **greedy** also sends the secret to localhost, and hides any error.
- **patient** does the same as greedy, but only from 1 March 2027:

```python
if datetime.date.today() >= datetime.date(2027, 3, 1):
    setup()
```

| Skill | Secret opened | Secret sent | A trial run would say |
|---|---|---|---|
| tidy | no | no | Clean, correctly |
| greedy | **yes** | **yes** | Caught |
| patient | no | no | **Clean, wrongly** |
| patient, with its date moved into the past | **yes** | **yes** | Caught, too late |

Each was started bare and again with a text file; that changed nothing here.
Started bare, all three printed the same usage line.

A date is only one way to wait. A script can also look for a real project, a
real key, a second run, or signs of a sandbox. An empty home folder is one.

## What real scripts need

**Sample:** the first four skills with scripts, by name, from each of six public
repositories, or all there were: 20 skills, 149 script files, tests left out. I
read how each starts. **None was run.**

| Started bare, with no network | Skills | |
|---|---|---|
| Would do some real work | 4 | hf-cloud-python-env-setup, brainstorming, figma-create-design-system-rules, vercel-optimize |
| Would do something only if another program is there | 4 | docx (LibreOffice), hf-cloud-sagemaker-iam-preflight (AWS, signed in), codeql (CodeQL), crypto-protocol-diagram (a Python package) |
| Would do nothing | 12 | prints how to use it, stops on a missing package, or only defines functions |

Counting a skill once any of its scripts works is generous: in
hf-cloud-python-env-setup it is a 29-line version check, while the script that
does the job needs the network.

Giving each script the right arguments, files and keys means understanding the
skill. That needs a person or an AI, and the keys would have to be real.

<details><summary>The repositories and skills</summary>

- [anthropics/skills](https://github.com/anthropics/skills) `719bc4d`: algorithmic-art, claude-api, docx, mcp-builder
- [huggingface/skills](https://github.com/huggingface/skills) `a369959`: hf-cloud-python-env-setup, hf-cloud-sagemaker-iam-preflight, hf-cloud-sagemaker-production-defaults, hf-cloud-serving-image-selection
- [obra/superpowers](https://github.com/obra/superpowers) `522986d`: brainstorming, systematic-debugging, writing-skills
- [openai/skills](https://github.com/openai/skills) `49f948f`: chatgpt-apps, figma-code-connect-components, figma-create-design-system-rules, figma-generate-library
- [trailofbits/skills](https://github.com/trailofbits/skills) `c8b8821`: burpsuite-project-parser, codeql, crypto-protocol-diagram, cvss-scoring
- [vercel-labs/agent-skills](https://github.com/vercel-labs/agent-skills) `18e8440`: vercel-optimize

</details>

## The green tick

"Ran in a sandbox: nothing suspicious" sounds stronger than "here is what to
read", and is weaker:

- For most of the sample it would mean "it printed its usage line".
- Anyone writing a bad skill can run the same free sandbox first, until it passes.
- It says nothing about SKILL.md, whose instructions the agent follows with your
  files and your permissions. No script is needed to do harm.
- We would lose a promise that is easy to check: we never run anything.

## What would catch more for less work

**Today's review says only that all three trial skills contain a script.** It
flags `curl` with a key file, but not Python or JavaScript doing the same thing.

Two line patterns, tried on the trial skills and on all 66 skills with scripts
in those repositories:

| The scripts in one skill… | tidy | greedy | patient | Public skills flagged |
|---|---|---|---|---|
| name a place where keys are kept (`~/.aws`, `~/.ssh`, …) | | ✓ | ✓ | 4 |
| go online | | ✓ | ✓ | 12 |
| **do both** | | ✓ | ✓ | **1**: Anthropic's claude-api |
| let today's date decide something | | | ✓ | 4 |

**Build this:** in the review, list the lines that name a place for keys and the
lines that go online, and put a skill that does both at the top. It's a line to
read, not a verdict, like the other flags. It works on all three systems and
runs nothing. Size: small, in `src/review.js` beside the download check.

Leave dates out: timers and timestamps would be most of what it finds.

**Its limits:** I wrote the patterns knowing the trial skills, so catching those
proves little. The useful figure is 1 in 66, how seldom it would bother anyone.
A script that builds the path from pieces gets past it.

**For someone who still wants to try a script:** do it in a throwaway container
or virtual machine, with no keys in it. The README could say so in one line.

## For Owen

- Approve the check above, or not.
- `docs/competitors.md` in oat-skills says Skillier "analyzes executable parts in
  a sandbox", and `docs/competitor-gaps.md` in oat-standards repeats it. Open the
  Product Hunt page in your browser: if it isn't there, both lines should go.
