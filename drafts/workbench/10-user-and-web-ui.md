# A1 User ↔ web UI (DRAFT, being discussed)

Status: draft; decisions recorded as the discussion goes. Mockups come after.

## Opening the app

- `livespec` starts the background app and opens the browser at
  `http://127.0.0.1:<port>/?t=<token>`; the token becomes a cookie. If the app is
  already running, the command opens a new tab on that instance.
- Several tabs are kept live over SSE. Closing every tab does not stop the app or
  its workers.
- First run: environment check (`git`, `pi`, `pi-acp`), then **Connections**,
  then **Add project**.
- The first screen is the **project list**.

## Connections (forge accounts)

The user connects accounts explicitly: Settings → Connections → **Connect** →
choose GitHub or Gitea → choose one of the accounts already logged in to the CLI.

| Forge | Accounts offered | Token |
|---|---|---|
| GitHub | every host/account in `gh auth status` | `gh auth token -h <host> -u <user>` |
| Gitea | every login in the `tea` config (url, user) | the login's token, read from the `tea` config file; `tea` is never run |

- A connection stores only *which* account (forge, host, user, tea login name).
  The token is read again when needed and kept in memory for a few minutes, so a
  re-login or refresh in the CLI is picked up without reconnecting.
- Each project is bound to one connection; commands pass the user explicitly,
  so the CLI's active account does not matter.
- Workers never see a token (D8).

### Permission check

On connect, and when the user presses **Check again**:

| Forge | How the scopes are read | Required | When missing |
|---|---|---|---|
| GitHub | `X-OAuth-Scopes` header of an API call made with the token | `repo`, `read:org`; `workflow` only if changes may touch `.github/workflows/` | show the exact command: `gh auth refresh -h <host> -u <user> -s <missing scopes>`, then **Check again** |
| Gitea | probe calls; Gitea answers 403 `token does not have at least one of required scope(s): [...]` for a missing scope | `write:repository`, `write:issue`, `read:user`, `read:organization` | Gitea cannot add scopes to an existing token: create a new token in *Settings → Applications* with the listed scopes, then update the tea login (`tea login delete <name>` + `tea login add --token …`), then **Check again** |

Per repository, the app also checks the user's permission on that repo (push and
issue write) when the project is added.

## Projects

- Location: `$HOME/ls_projects/<owner>/<repo>/` (root configurable in Settings).
  Each change gets a worktree under `<repo>/.worktrees/<change-name>/`.
- Clone over HTTPS with the token passed per command; the stored remote URL holds
  no token.
- **Add project:** choose a connection → search the repositories that account can
  reach → pick → clone (reuse the folder if it exists with the same `origin`) →
  open the project.

## Project screen

- **Default view: the project board**, a task list grouped by state (below).
- **Chat replaces the board** in the main area (a view switch, not a side panel).
  The switch keeps the state of each view: scroll position, open dialog, draft
  message.
- The chat contains **widgets** that the orchestrator provides.

## Chat widgets

A widget is a reference to a domain object (kind + id), not a copy of it. It
always renders the **current** state, updated live over SSE. The message text
around it already says what the state was when it was sent, so the widget shows
no "at send time" marker.

| Widget | Shows | Actions |
|---|---|---|
| Change | name, phase, unit progress, pending requests | open the change page |
| Request | one gate, question, stuck report, triage, amendment or decision | open its review screen |
| Worker | role, task or unit, state, short log tail | open the log, stop |
| Scout report | summary, affected capabilities | open the full report |
| Spec diff | the spec delta of a change | open the full diff |
| PR / CI | PR state, checks, new review comments | open on the forge |
| Issue | issue title, state, labels | open on the forge |

A widget whose object was deleted (for example, an abandoned change) shows that
state instead of disappearing.

## Project board (task list)

Not a kanban board. One list of changes, grouped by state; no drag and drop.
A phase moves only through its gate or checks, so the board offers no way to move
one.

```text
ttdua/livespec                     [Board | Chat]            ● 2 waiting for you

▾ Waiting for you (2)
  per-ip-cap      #12   Define   🚦 Define gate to review          3h
  auth-refresh    #15   Build    ⛔ U3 stuck: pick a way out        20m
▾ In progress (2)
  auth-refresh    #15   Build    ⚙ 2 workers · units 3/5           now
  search-index    #18   Review   ⚙ reviewer running                5m
▾ Waiting for others (1)
  rate-headers    #9    Ship     ⏳ CI running on PR #30           12m
▸ Fixes (1)
▸ Closed (5)
```

Row: change name, linked issues, phase, one status line saying who it waits for
and what is needed, time since the last change. A click opens the change page.

Open points for the board:

- the exact groups (see the chat);
- sort order inside a group.
