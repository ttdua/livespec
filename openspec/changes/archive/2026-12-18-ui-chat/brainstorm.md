## Design Summary

The project chat is a dialog of the dialog stack (`chat:<projectId>`), built on the two-panel layout of `ui-shell-dialogs`. It is the user's single conversation with the project's orchestrator (one chat per project, no per-change chat), as issue #52 and `10-user-and-web-ui.md` §7, "Chat widgets" and `20-agents.md` "References and search" settle.

Living specs this change builds on:

- `orchestrator`: Chat messages, Posting a user message, Thread replies, Every handled user message has one routing record, Hand-back, Chat list read, Chat message events.
- `inputs`: Routing records, Routing redirects, List routing records, Routing events.
- `references-search`: Reference chips in messages, Fuzzy search, Kind prefixes and short queries, Reference resolution (`resolveMany`), Item sources.
- `ui-shell-dialogs`: Two-panel dialog layout, Dialog kinds are registered, Dialog stack, Breadcrumb, Escape and Back close the top dialog, Dialog state is kept, Draft answers persist, Deep links, Live data over SSE, Keyboard shortcuts.
- `domain-contracts`: ForgePort issues, ForgePort pull requests.
- `user-journeys`: Journeys cover user scenarios, Seeding outside the agent.

Specified requirements this change alters (stated explicitly, not silently):

- `orchestrator` gains a user redirect: today `route_message` refuses an already routed message with `already-routed`, and only Hand-back or the fallback can change a routing. The user's one-action redirect is a new service operation.
- `ui-shell-dialogs` "Dialog kinds are registered": a kind may also provide its own related panel (the chat's related panel depends on the visible messages, not on a fixed `ItemView.related`), and the stack gains "open or return" for the chat.
- `domain-contracts` "ForgePort issues": the port gains a read of open issues and pull requests together and a search over both. The existing issue-only reads stay unchanged.
- `user-journeys` "Seeding outside the agent": the allowed fixture functions gain the chat seed.
- `ui-shell-dialogs` gains a rule for every dialog: a reference is shown as an interactive chip with kind, title and current state, never as a raw `ref:` text, id or bare number. The existing spec dialogs (requirement, decision, document texts, which today print the raw text) adopt it in this change.
- `composition-root`: the references projector also gets the `change` item source.

### What the user sees and does

**Opening and closing**

- **Chat** on the project board opens the chat over the board. **Chat** in any dialog header, or the global shortcut `Ctrl/⌘+J`, opens it on top of the current stack.
- When the stack already holds the chat, opening it again closes the dialogs above it and returns to it, so the stack holds at most one chat.
- Opened on top of an item's dialog, the composer is prefilled with an `@` chip of that item when the draft is empty. The user can remove the chip. There is no hidden context parameter: the chip is the context, which also gives the orchestrator its explicit reference.
- A widget, an `@` chip or a related row opens that item's dialog on top of the chat. Closing it returns to the chat as it was (scroll position, draft).
- `Esc`, Back and the breadcrumb close the chat like any dialog. The draft is saved on the server and the scroll position is kept for the tab, per project, so the chat keeps its state while closed.

**Composing and sending**

- `@` opens a fuzzy search over every livespec item of the project, with the kind prefixes (`chg:`, `req:`, `u:`, ...). Each result shows kind, path, title and state. The chosen item becomes an atomic chip.
- `#` opens a picker of the repository's open issues and pull requests (one number space on GitHub and Gitea). Typing a number or text filters it, and each row says `issue` or `PR`. The chosen item becomes a chip that keeps its kind (`ref:issue/<n>@1` or `ref:pull-request/<n>@1`) and its title as the chip label. This is the "issues picker" of the scope. Without a connected forge the picker says so.
- Text typed as `#99` or `@name` without picking from a picker stays plain text: only picked items become chips, so nothing is guessed.
- `Esc` in an open picker closes the picker only. `Enter` sends, `Shift+Enter` adds a line. Validation errors (blank, over 20000 characters) show under the composer.

**Reading**

- Newest messages at the bottom. Scrolling up loads older pages, and new messages arrive live.
- Messages in a change's or Shaping's thread are labelled. **Reply** on an orchestrator message posts in its thread.
- **Everything that names an item is interactive.** Nothing that refers to an item is shown as a bare id or number:

  | Element | Shows | Click |
  |---|---|---|
  | `#` chip (issue) | issue icon, `#99`, title, state (`open`, or `not open`) | opens the issue on the forge (new tab) |
  | `#` chip (PR) | PR icon, `#30`, title, state | opens the PR on the forge (new tab) |
  | `@` chip | kind icon, title, current state; marked when the item changed since the message was sent or was deleted | opens the item's dialog on top of the chat |
  | Widget | the card of its kind (see "Chat widgets"): current state and the kind's actions | opens the item's dialog, or the forge for PR/CI and Issue widgets |
  | Routing line target (`→ per-ip-cap`, `→ Shaping: …`) | target name and state | opens the target's dialog |
  | Thread label of a message | change or Shaping name | opens its dialog |
  | Related panel row | kind, title, state | opens the item's dialog |

  Chips in the user's and the orchestrator's messages render the same way, in the composer too (before sending). Title and state come from the item's current data; when it cannot be read (forge unreachable, item gone), the chip falls back to the label stored in the message and the item's state says so, and the link still works for `#` chips.
- A deleted item shows that state instead of disappearing.
- Hover or keyboard focus on a chip shows its path (for example `rate-limit › Per-IP cap`); chips are reachable with `Tab` and open with `Enter`.

**Routing and redirect**

- Under every user message a routing line says where it went: `→ <change>`, `→ Shaping: <title>`, `→ answered`, `→ command`, or `routing…` while it has no routing.
- **Redirect** offers: *Send to change…* (`@` search limited to changes), *Open a Shaping* (title), *Add to Shaping…* (list of open Shapings), *Just answer*. The line changes at once, and the redirect is recorded and the message forwarded again.
- An Input already delivered to the previous change is not withdrawn; the redirect forwards to the new target only.

**Related panel (live)**

- **Waiting for you**: the project's open requests (ask line, why now).
- **Running now**: started changes and Shapings with their status line.
- **In this conversation**: every item referenced in the visible messages, grouped by kind.

### Interactive references everywhere

The user works faster when every reference reads as what it is and opens with one click. So the chip rendering of the chat is not chat-only:

- One shared reference chip and one rich text renderer (text with chips, no raw HTML) are used by the chat and by every dialog that shows a reference: text with chips, evidence, sources, routing targets.
- A livespec item opens its dialog on top of the current one; an issue or PR opens on the forge. The chip says when the item changed since it was referenced or was deleted.
- Chips of a screen resolve in one batch (livespec items and forge items each), so a dialog's requests do not grow with its number of chips.
- In this change: the chat and the existing spec dialogs. The dialogs of `ui-review-*` (#53 to #55) and `ui-timelines` (#56) reuse the same chip under the new rule; a note is added to those issues, their scope is not edited here.

## Alternatives Considered

### Alternative A: Chat as its own page or side drawer, outside the dialog stack
- **Approach**: A route or a persistent drawer that floats over every page.
- **Pros**: Always visible next to other work.
- **Cons**: Duplicates stacking, breadcrumb, deep links and state keeping. An item opened from the chat would not return to the chat on close.
- **Why not chosen**: §7 settles the chat as a dialog. The stack already provides return-to-chat, deep links and kept state.

### Alternative B: Screen context as a hidden parameter, or as the item's thread
- **Approach**: Attach the screen the chat was opened from to the message as hidden context, or post into that change's thread.
- **Pros**: No visible chip to manage.
- **Cons**: A hidden parameter is invisible to the user and is not an explicit reference for routing (the orchestrator attaches only on an explicit reference). It also changes the message schema. A thread post goes straight to the main agent, bypassing the orchestrator, which recreates a per-change chat.
- **Why not chosen**: A prefilled `@` chip is visible, removable, and already the routing signal the design relies on.

### Alternative C: `#` limited to issues, pull requests later
- **Approach**: Use the existing `listOpenIssues`/`searchIssues` only.
- **Pros**: No port change.
- **Cons**: `#<n>` on GitHub and Gitea names an issue or a PR in one number space. The adapters already receive PRs from the issues endpoints and filter them out, so excluding them is extra work against what the user expects.
- **Why not chosen**: Adding an issues-and-PRs read to `ForgePort` is cheap (the adapters drop a filter) and matches the forges' own `#` model.

### Alternative D: Fake item sources only for widgets in this change
- **Approach**: Widgets resolve only items indexed by the dev fixture's fake source, and all real indexing goes to follow-ups.
- **Pros**: Smaller scope.
- **Cons**: The change widget, the most common one, would read "deleted" in production, failing "widgets show the current state of their item" outside the fixture.
- **Why not chosen**: A real `change` item source is small and owned by the existing `changes` package.

## Agreed Approach

The chat is the dialog kind `chat:<projectId>` in the existing stack (rejecting A). Context comes from a prefilled `@` chip of the dialog below (rejecting B). `#` picks issues and pull requests through two new `ForgePort` reads (rejecting C). Change widgets resolve through a real `change` item source (rejecting D). The redirect is a new user operation of the orchestrator service over the existing forward and routing redirect.

## Key Decisions

- The chat is a dialog in the stack. Opening it when the stack holds it returns to it by closing the dialogs above (no second chat).
- Opening the chat over an item's dialog prefills an `@` chip of that item, only when the draft is empty.
- `@` searches livespec items, `#` searches the forge's open issues and pull requests together. `#` chips keep their kind.
- `ForgePort` gains reads of open issues and PRs together and a search over both. The existing issue-only methods stay, and the adapters, fake and contract suite are updated.
- Every element that names an item (chips, widgets, routing targets, thread labels, related rows) is rendered with its kind, title and state and is clickable: livespec items open their dialog on top of the chat, issues and PRs open on the forge. No bare ids or numbers.
- Only items picked from the `@` or `#` picker become chips; typed `#99` or `@name` stays text.
- Interactive references are a rule of every dialog (`ui-shell-dialogs`): one shared chip and rich text renderer, built in this change and applied to the chat and the existing spec dialogs; later dialog changes reuse it.
- `#` chips resolve with one forge read of the open items per chat page and keep the title as their label. A number not in it shows its stored title, "not open" and its forge link. Closed vs merged needs indexing (follow-up).
- The user redirect is an orchestrator operation: recorded as a routing redirect and forwarded again. A delivered Input is not withdrawn.
- A real `change` item source is added in `changes` and wired in the composition root. Issue/PR indexing and a `shaping` reference kind are follow-ups, and the chat opened over a Shaping prefills nothing until then.
- The Worker widget offers *open* only in this change; *stop* belongs to `ui-timelines` (#56).
- Journeys are seeded through a new dev-fixture `seedChat`, added to the journey seed allowlist.

## Open Questions

None. Follow-ups opened: #231 (issue and PR indexing for references, closed/merged state), #232 (the `shaping` reference kind); the Worker widget's stop action is noted on `ui-timelines` #56, and the shared chip rule on #53 to #56.
