# Vibe Check: next

**You built something. Get the one next thing to do to get your first user.**

For people who can build with AI and have never sold anything. It lives inside the coding agent you already use. It gives you one small step, with the message already written, then asks how it went before giving you another.

In Claude Code it is one quiet row above the prompt, with a little robot called Glitch. You keep coding, and your chat stays about your code. When Claude is busy, Glitch may remind you. Open the step when you have a minute, and answer right there:

![Two views of Claude Code. On top, Glitch says: Claude is busy, so you have a minute. Want to do your step? Below, the opened step with a message to copy and buttons to say how it went.](docs/glitch.png)

In Codex and Antigravity, or if you prefer to chat, it is one command:

```
you    /next

vibe   RepBuddy looks like a web app that builds a 15 minute home workout
       from the gear you own. Who is it for, and do you know anyone
       like that?

you    people who train at home. a couple of my friends do

vibe   Today: message one of those friends and ask about the last time
       they trained at home. Leave RepBuddy out of it for now.

         Hey, random question: last time you trained at home,
         how did you decide what to do?

       Done when: the message is sent, whatever they reply.
```

Didn't do it? No guilt, you get a smaller step. Nobody answered? You get another person to try.

Don't know anyone? It looks on the web for a real one: a café with its address and a good time to visit, or a forum where people talk about the problem right now, with the link.

## Install

Pick the tool you use. There is no account and no API key. If you see "git not found", install [Git](https://git-scm.com/downloads), open a new terminal and try again.

### Claude Code

Start Claude Code in your terminal and type these, one at a time:

```
/plugin marketplace add ekontoTURBO/vibe-check-next
```

```
/plugin install vibe-check@vibe-check
```

Then start Claude Code in the folder that holds your app's files. The row appears above the prompt.

- **Use it with the keyboard:** press `ctrl+x`, then `tab`. Move with `tab`, press with `enter`, go back to your code with `esc`.
- **Hide it:** choose Hide. Type `/step` to bring it back.
- **Glitch, the little robot,** lives next to where you type. He pops up for 30 seconds when a step is still open and Claude is busy, or when you come back the next day. At most once every 3 hours per project, and after 4 times for one step he leaves you alone. To stop him, open the row and choose "Pop-ups: on" so it changes to "Pop-ups: off". He needs the full-screen view and a window at least 100 columns wide; in a smaller one the row speaks for him.
- **Several terminals?** Terminals in the same project share one step. Each project has its own.
- **No row?** It needs a README, a package file or an `index.html` in the folder; type `/step` to open it anyway. Still nothing? Update Claude Code (this was tested on 2.1.358), or type `/next` and do it in the chat.

Using VS Code or the desktop app? Plugins are shared on the same computer, so installing it once in the terminal is enough. In VS Code you can also type `/plugins`, add `ekontoTURBO/vibe-check-next` under Marketplaces and install `vibe-check`.

#### See your step on your phone

Type `/phone` and choose "Show the code". In the Vibe Check app on your phone, choose "Connect my computer" and scan it. Your phone then shows the same step, and whatever you answer on one shows up on the other. To stop, open `/phone` again and choose Disconnect. The phone app is still being tested.

#### Look on Google Maps too (optional)

Vibe Check finds places by searching the web, which needs nothing from you. If you have your own key for Google's [Places API (New)](https://developers.google.com/maps/documentation/places/web-service/overview), you can add it in the plugin's settings (type `/plugin`), and it also looks on Google Maps for local businesses. Google bills you for that after its free monthly amount.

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
- **Come back any time.** It remembers the step you were on.
- **You send the messages, not the agent.** You copy the text and send it yourself.
- **It is told not to help with spam** or made-up user numbers.
- **It knows where you are.** It reads status files like `METRICS.md` or `TODO.md` in your project, so it does not tell you to find out what you already know.
- **It speaks your language.** Write in Polish, get Polish back.

## Your notes and your privacy

Your notes are one readable file, `.vibe-check/journey.md`, in your project. You can edit or delete it whenever you like. The folder tells git to ignore it, which keeps what people told you out of your repo. If you zip or upload your whole project some other way, leave `.vibe-check` out. Your agent is told not to write down surnames, emails, phone numbers and usernames.

Which steps are yours, when Glitch last spoke and whether pop-ups are off are remembered by Claude Code on your computer, outside the project.

We collect nothing, and there is no tracking. If you connect a phone, your notes go through our server, locked on your computer with a code that only your phone gets, so we cannot read them. The locked copy is deleted when you disconnect (if you are offline, as soon as you are back), or 30 days after the last change. Without a phone, nothing goes to us at all.

There are two parts, both open to read:

- [One text file of instructions](skills/next/SKILL.md), used in all three tools.
- [A small program](ambient) that draws the row in Claude Code. When you press Start or answer, it sends these to Claude through your own Claude Code login, which counts towards your normal usage: your README, your package file (such as `package.json`), your `index.html` if there is one, up to six files in the main folder or `docs/` named like `STATUS`, `METRICS`, `PROGRESS`, `GOAL`, `ROADMAP`, `TODO`, `NOTES` or `CHANGELOG`, your notes and your answer. It does not read your chat, your other code or `.env` files, and the only project files it writes are the notes and the file that hides them from git.

When a step needs someone you don't know, a helper searches the web through your Claude Code. It gets a description like "small cafés in Gliwice", not your notes, and it can only search and open web pages. Claude Code may ask you to allow that. If you say no, you get a step without it.

Your AI provider's own privacy terms still apply.

In the chat, your agent may ask before it saves the notes. That is its normal safety question. Pick the one-time yes: "allow all edits this session" covers your other files too.

## Uninstall

| Tool | Command |
|---|---|
| Claude Code | `/plugin uninstall vibe-check@vibe-check` |
| Codex | `codex plugin remove vibe-check@vibe-check` |
| Antigravity | `agy plugin uninstall vibe-check` |

Your notes stay in your project until you delete the `.vibe-check` folder.

## Help make it better

The most useful thing you can tell us is what happened after you got a step: did you do it, and if not, why? Open an issue, and leave out the names of the people you talked to.

To change the advice, edit `skills/next/SKILL.md`. To change the row, edit `ambient/`. Then:

```
npm test            # quick checks, free, needs Node 22 or newer
npm run test:row    # presses every button of the row, free, needs Claude Code
npm run test:live   # plays real conversations in Claude Code, uses your tokens
```

The thinking behind it is in [docs/design.md](docs/design.md). The files in `ambient/vendor/` are open-source parts for the lock and the QR code; where they come from is in [their license file](ambient/vendor/LICENSES.txt).

## License

[MIT](LICENSE)
