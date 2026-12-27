# Suggested skills

**Skills: Suggest Skills for a Task…** compares the words you type with the name and description of each installed skill. It runs on your computer in plain code: no AI model, and nothing is sent.

It only suggests. Your agent still decides by itself which skills to use, and nothing here turns one on, installs one or runs one.

## How it matches

- Forms of a word count as the same: "deploying", "deploys" and "deployment". The endings are English ones. A few words that only look like a form of another are kept apart, such as "presentation" and "present".
- Words such as "the" and "please" are ignored. Words that go with any task, such as "write", "new" and "back", help with the order, but a skill isn't suggested because of them alone.
- A word that few of your skills have counts for more, and so does a word in the skill's name.
- What a description says the skill is **not** for is left out: "Do not use for databases".

It doesn't know that two different words mean the same. If a skill isn't suggested, try a word from its description.

## How well it does

Measured on 112 short made-up tasks over 32 made-up skills ([the list](../test/fixtures/suggest-tasks.js)). They were written in two rounds, each before the matching was written or changed for it:

| | All | Used while tuning | Set aside |
|---|---|---|---|
| The right skill is first | 64 of 72 | 30 of 36 | 34 of 36 |
| The right skill is in the first three | 67 of 72 | 33 of 36 | 34 of 36 |
| Something is suggested when nothing fits | 7 of 40 | 0 of 20 | 7 of 20 |

**When nothing fits, expect a wrong suggestion about one time in three**, as in the tasks set aside. The second round was meant to bring that down. More words that don't count alone, and fewer mix-ups such as "present" for "presentation", took it from 4 of 20 to 0 in the tasks looked at, and changed nothing in those set aside: 7 of 20 before and after. No right suggestion was lost.

A stricter rule doesn't help either. Asking for two matching words, or for half of the task's words, would also drop many right suggestions: "my homepage takes 8 seconds to load" and "figure out why I get a null pointer error" match on one word of four. Telling the two apart takes knowing what words mean, which plain code doesn't. So the list shows the words that matched: if they aren't what you meant, the skill doesn't fit.

Expect less with your own skills. The same author wrote the skills and the tasks, the made-up descriptions are short and clear, and there are only 32. To see each wrong answer: `SHOW=1 node --test test/suggest.test.js`.

## Nearly the same description

Two skills are pointed out when at least 60% of the words in their descriptions, taken together, are in both. An agent chooses mostly by the description, so it may pick either one. Remove one, or make the descriptions say how they differ. The same skill installed in two places isn't pointed out.
