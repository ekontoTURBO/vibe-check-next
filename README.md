# Vibe Check: next

**You built something. Get the one next thing to do to get your first user.**

For people who can build with AI and have never sold anything. It lives inside the coding agent you already use. It gives you one small step, with the message already written, then asks how it went before giving you another.

```
you    /next

vibe   RepBuddy looks like a web app that builds a 15 minute home workout
       from the gear you own. Who is it for?

you    people who train at home, a couple of my friends do

vibe   Today: message one of those friends and ask about the last time
       they trained at home. Leave RepBuddy out of it for now.

         Hey, random question: last time you trained at home,
         how did you decide what to do?

       Done when: the message is sent, whatever they reply.
```

Didn't do it? No guilt, you get a smaller step. Nobody answered? You get another person to try.

## Install

Pick the tool you use. There is no account, no API key and nothing to set up.

### Claude Code

Type these inside Claude Code, one at a time:

```
/plugin marketplace add ekontoTURBO/vibe-check-next
```

```
/plugin install vibe-check@vibe-check
```

Then open your project and type `/next`. If it is not there yet, run `/reload-plugins`. If another add-on already uses that name, type `/vibe-check:next`.

### Codex

Run these in your terminal:

```
codex plugin marketplace add ekontoTURBO/vibe-check-next
codex plugin add vibe-check@vibe-check
```

Then open your project in Codex and type `$next`.

### Antigravity

Run this in your terminal:

```
agy plugin install https://github.com/ekontoTURBO/vibe-check-next
```

Then open your project with `agy` and type `/next`.

In all three you can also just ask: "how do I get my first user?"

## Good to know

- **Open your agent in your project's main folder.** That is where your notes are kept.
- **Come back with the same command.** It remembers the step you were on.
- **It never sends anything.** You copy the message and send it yourself.
- **It won't help you spam people** or make up user numbers.
- **It speaks your language.** Write in Polish, get Polish back.

## Your notes and your privacy

Your notes are one readable file, `.vibe-check/journey.md`, in your project. You can edit or delete it whenever you like. The folder hides itself from git, so what people told you doesn't end up in a public repo. It is told to leave out surnames, emails, phone numbers and usernames.

We collect nothing. There is no server, no tracking and no background program: the whole add-on is [one text file of instructions](skills/next/SKILL.md). Your coding agent reads your project and your notes the way it always does, so your AI provider's own privacy terms still apply.

Your agent may ask before it saves the notes. That is its normal safety question, and saying yes only lets it edit the file it shows you.

## Uninstall

| Tool | Command |
|---|---|
| Claude Code | `/plugin uninstall vibe-check@vibe-check` |
| Codex | `codex plugin remove vibe-check@vibe-check` |
| Antigravity | `agy plugin uninstall vibe-check` |

Your notes stay in your project until you delete the `.vibe-check` folder.

## Help make it better

The most useful thing you can tell us is what happened after you got a step: did you do it, and if not, why? Open an issue, and leave out the names of the people you talked to.

To change the skill, edit `skills/next/SKILL.md`, then:

```
npm test            # quick checks, free, needs Node 22 or newer
npm run test:live   # plays real conversations in Claude Code, uses your tokens
```

The thinking behind it is in [docs/design.md](docs/design.md).

## License

[MIT](LICENSE)
