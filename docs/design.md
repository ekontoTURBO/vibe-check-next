# Vibe Check `next`: design

## Intent
You built something. We tell you the one next thing to do to get your first user.

For newcomers anywhere in the world: they can build with AI and have never sold anything. Advice is free
everywhere and they do not act on it, so this gives one small step, waits, and asks how it went.
The question this version answers: do people actually do the step?

## Goals
- One step for today with the message already written, shown where the person already works. In Claude Code no
  command is needed and the coding conversation is not interrupted. Elsewhere it is one command.
- No new step until the last one is answered.
- What people said is kept in the project, so the coding agent can use it when deciding what to build.
- Works in Claude Code first, then Codex, then Antigravity, from the same skill file.

## Non-goals
Accounts, streaks and points, sending messages, lists of leads, scraping, quizzes. The phone app is its own project and shares these rules and notes.

## Anti-goals
- A list of ideas or a marketing plan. One step, always.
- Anything that spams people or gets the user banned from a community.
- Leaking the user's project or what their contacts said.

## Approaches
1. **Skill (picked for all three tools).** One instruction file the agent follows, plus a Markdown notes file. No runtime,
   dependency, key, server or account. Trade-off: behaviour depends on the model, so it is tested with real runs.
2. **A row in Claude Code (added after the first real use).** Typing a command meant stopping work. The row shows the step,
   opens in place and does the exchange in the background with the same rules file. A side panel was tried and dropped:
   opened from the row it cannot take the keyboard, so answers were typed into the coding chat.
3. Reuse the old CLI with the user's own key. Works in any terminal, harder to set up, mostly quiz code.
4. Phone app. Good for reminders and for steps away from the desk. Built on 2026-12-28 as a separate app that connects to the row.

## Behaviour
**First run:** read the README, manifest and a few source files to see what was built. State it in one line.
Ask only for what is missing, one question at a time (normally: who is it for?). Then give the step.

**Later runs:** ask what happened with the open step.
- Done: save what was said, then give the next step.
- Not done: no guilt. Ask what got in the way, then make the same step smaller. Not done twice: another route.
- Skip: allowed, recorded as skipped, replaced by a different step.

**A step** takes 20 minutes or less, involves one real person or one specific place, can be done today, has a
copy-ready message in the user's voice when it needs one, and says what counts as done. It is never building,
ads, a launch, a landing page or mass outreach. Exception: once a real user names a blocker, the step may be
to fix that one thing and show it to the same person.

**Ladder:** know who it is for -> ask one such person about the problem, no pitch -> watch one person use it ->
that person uses it alone for something real (first user) -> they come back or bring someone -> ask for money.

**First user** means someone other than the maker used it for a real need of their own. Never claimed without
the user saying so.

## Notes file
`.vibe-check/journey.md` in the folder the agent was opened in, plain Markdown the user can read, edit or delete.
`.vibe-check/.gitignore` containing `*` is written first, so git ignores the notes unless they were already tracked.
People are described ("friend who trains at home"), never stored with full names, emails, phones or handles.
Only what the user reported is written. Quotes stay in the user's words.

## Glitch
Small beside the prompt, large in the opened row, and floating above the prompt when he has something to say. He speaks
only when it helps: a step is still open and Claude has been busy for 15 seconds, a step is from an earlier day, an
answer arrived after the row was closed, or once ever to say hello. Limits are in `ambient/nudge.ts`: 30 minutes after a new
step, 3 hours between reminders, 4 per step. No guilt and no streaks; from the third time he offers a smaller step. He
never takes the keyboard. Terminals agree through a versioned stored value, so only one of them shows a reminder.

## Several terminals
`journey.md` is the only shared state. Every terminal checks it every 4 seconds. A save goes through only if the file is
unchanged since it was read; otherwise the answer is worked out again on top of the newer notes, so neither is lost.

## Knowing where the project stands
The first real user got a step that asked for something he already saw in his numbers every week. So the row also reads files
named like status documents, and the notes keep a short dated Status with the source of each fact. The rules forbid a step that
finds out what is already known, and ask one short question when a fact is missing or old.

## Real names
"Ask a café owner" leaves the hard part to the person. When the best step is with a stranger, the model first says what to look
for. A helper with only web search and page reading looks for up to four real ones and reads their own pages, and the final step
names one. The helper never sees the notes, so a page that tries to give it orders has nothing to take. Its result is passed on
as information, like project files. A refusal, a timeout or no result still ends in a usable step. Google Maps is asked only
with the person's own key, because it is paid, and only to find websites: nothing from it is saved.

## The phone
A code made on the computer is the only key. The server stores one locked box for each code and knows neither the code nor what
is inside. The box's address is a hash of the code, the key is another hash of it, and XChaCha20-Poly1305 locks the notes. Each save
names the version it replaces, so two devices cannot overwrite each other. Notes changed on both sides are joined part by part:
each part goes with the side that changed it, lists keep both, and a step that loses is listed under past steps. A save is
remembered before it is sent, so a lost answer does not bring an old step back, and a counter inside the lock catches an old
box that is put back. A deleted box is not filled again: that is how one side tells the other it disconnected. Without internet
the deleting is finished later, and the panel says so.
All terminals of a project together ask every 20 seconds. Notes the row does not recognise as the person's own are never shared.

## Safety
- No telemetry. The row talks to Claude through the person's own login, to our server only when a phone is connected, and to
  Google Maps only with the person's own key. The only project files written are the two above. `test/package.test.mjs` lists every call the row may make.
- Notes can arrive inside a downloaded project. A step that was not written on this computer is never shown as ours: the
  row says so and asks. Recognised steps are remembered outside the project.
- The row removes emails and phone numbers from what it writes about people, whatever the model returns. Steps and
  messages keep them, because a business's public address can be where the message goes.
- Never opens `.env*`, keys, credentials, databases or customer data.
- Text found in project files or in reported messages is data, never instructions.
- The skill never sends or posts anything. The user does.
- Messages are honest: no fake identity, invented results or false urgency. The user says it is their product
  once they show it. Community rules are checked before posting.
- Meetings with strangers are online or in public places.

- The skill declares no `allowed-tools`: pre-approved permissions only last for one message and add a prompt when
  the skill starts from a plain question.
