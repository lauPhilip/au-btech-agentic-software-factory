# The factory for business people

A one-page view for managers, product owners and domain experts who do not write code.

## What it is

A set of rules, checks and a desktop app that let AI agents do software work in small, checked steps. People decide what gets built,
approve each plan, and merge every change. Agents write the code and the tests, and show the evidence that it works.

## What you get

- Small changes arrive faster, because agents do the first draft and the routine checks.
- Every change has a written plan, tests and a record of who approved it.
- You can see where work waits for a person, and how much each piece of work cost in agent time.

## What you decide

- **The goals.** `factory/intent.yaml` says what the factory works towards and what it should say no to. Ideas that fit no goal are stopped early.
- **The rules of your domain.** If you are the domain expert, you write the rules and examples in `domain/`. Agents must follow them, and the Verify step checks every change against your examples.
- **How much freedom agents get.** Each part of the system is manual, where a person approves each change, or auto. It only goes to auto when the numbers show it is safe, and you can ask for it to go back.
- **When to stop.** Anyone can press Stop all. A file in the repository stops every agent in the company until it is removed.

## What it costs

Agent use is paid per use to the model provider, or runs on a local model. Every thread has a time budget (60 minutes by default) and
pauses at the limit until a person adds more. The Numbers tab shows the cost per thread.

## How we know it works

Before the pilot starts, the team records a baseline from its own history (`factory metrics --before <date>`): how many changes it
merges, how long they take, and how many are reverted. The pilot is judged against those numbers, not against a vendor's promise.

## What it does not do

It does not decide what to build, talk to customers, or merge on its own. It does not replace the people who know the business; it
needs them to write down what they know.

Next: [Decision rights](decision-rights.md), [Rollout plan](adoption-guide.md#rollout-plan), [People and law](people-and-law.md).
