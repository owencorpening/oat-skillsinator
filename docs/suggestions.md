# Suggested skills

**Skills: Suggest Skills for a Task…** compares the words you type with the name and description of each installed skill. It runs on your computer in plain code: no AI model, and nothing is sent.

It only suggests. Your agent still decides by itself which skills to use, and nothing here turns one on, installs one or runs one.

## How it matches

- Forms of a word count as the same: "deploying", "deploys" and "deployment". The endings are English ones.
- Words such as "the" and "please" are ignored. Words that go with any task, such as "write" and "new", help with the order, but a skill isn't suggested because of them alone.
- A word that few of your skills have counts for more, and so does a word in the skill's name.
- What a description says the skill is **not** for is left out: "Do not use for databases".

It doesn't know that two different words mean the same. If a skill isn't suggested, try a word from its description.

## How well it does

Measured on 80 short made-up tasks over 26 made-up skills ([the list](../test/fixtures/suggest-tasks.js)), written before the matching was:

| | All | Used while tuning | Set aside |
|---|---|---|---|
| The right skill is first | 53 of 56 | 26 of 28 | 27 of 28 |
| The right skill is in the first three | 55 of 56 | 28 of 28 | 27 of 28 |
| Something is suggested when nothing fits | 3 of 24 | 1 of 12 | 2 of 12 |

Expect less with your own skills. The same author wrote the skills and the tasks, the made-up descriptions are short and clear, and there are only 26. To see each wrong answer: `SHOW=1 node --test test/suggest.test.js`.

## Nearly the same description

Two skills are pointed out when at least 60% of the words in their descriptions, taken together, are in both. An agent chooses mostly by the description, so it may pick either one. Remove one, or make the descriptions say how they differ. The same skill installed in two places isn't pointed out.
