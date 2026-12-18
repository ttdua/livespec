## Why

The orchestrator, its routing and the reference search exist, but the user has no way to talk to them: no chat screen, no way to see where a message went or redirect it, and dialogs show references as raw text. The project chat dialog is the user's single entry point to the orchestrator, and interactive references make every dialog readable and navigable with one click.

## What Changes

- New `chat:<projectId>` dialog kind: the conversation with live widgets, a composer with `@` (livespec items) and `#` (forge issues and pull requests) pickers, a routing line under each user message with a one-action redirect, and a related panel (Waiting for you, Running now, In this conversation).
- Opening the chat: from the board, from any dialog header and with `Ctrl/⌘+J`; when the stack already holds the chat, the dialogs above it close. Over an item's dialog the empty composer is prefilled with that item's `@` chip.
- Interactive references in every dialog: one shared reference chip and rich text renderer; the existing spec dialogs adopt them.
- The orchestrator service gains a user redirect of a routed message; "Just answer" resubmits the message to the conversation through the hand-back path.
- `ForgePort` gains a list and a search of open issues and pull requests together; GitHub and Gitea adapters, the fake and the contract suite follow.
- `@livespec/changes` gains a `change` item source, wired into the references projector.
- The dev fixture gains `seedChat`; journeys for every user scenario of the chat.

**User redirect**
- From: a routed message changes routing only through Hand-back or the fallback; `route_message` refuses it with `already-routed`.
- To: the user can redirect any routed user message to a change, a new or open Shaping, or a plain answer; the redirect is recorded and the message forwarded again.
- Reason: "every routing is visible and reversible" (`20-agents.md`), acceptance criterion of #52.
- Impact: non-breaking; adds a service operation.

**References in dialogs**
- From: dialogs print reference texts or ids as they are stored.
- To: every reference renders as a chip with kind, title and current state that opens the item.
- Reason: references must be readable and usable without copying ids.
- Impact: non-breaking; spec dialogs render through the shared renderer.

**Forge reads**
- From: `ForgePort` lists and searches issues only, dropping pull requests.
- To: it also lists and searches open issues and pull requests together, each with its kind.
- Reason: `#<n>` names an issue or a PR in one number space on GitHub and Gitea.
- Impact: non-breaking; existing methods are unchanged.

## Capabilities

### New Capabilities
- `ui-chat`: the project chat dialog: opening, composing with `@` and `#`, conversation and widgets, routing line and redirect, related panel, its remote functions and request budget.

### Modified Capabilities
- `ui-shell-dialogs`: a dialog kind may provide its own related panel; opening a dialog already in the stack can return to it; references render as interactive chips in every dialog.
- `orchestrator`: user redirect of a routed message.
- `domain-contracts`: `ForgePort` lists and searches open issues and pull requests together.
- `forge-github`: issue and pull request reads for the new port methods.
- `forge-gitea`: issue and pull request reads for the new port methods.
- `change-lifecycle`: a `change` item source for the reference index.
- `composition-root`: the references projector gets the `change` item source; the chat service is bound.
- `ui-specs-view`: spec dialog texts render references as chips.
- `ui-board`: the board offers a `Chat` action.
- `user-journeys`: the seed allowlist gains `seedChat`.

## Impact

- Code: `packages/orchestrator` (redirect), `packages/contracts` (forge port, fake, contract suite), `packages/forge` (GitHub, Gitea), `packages/changes` (item source, depends on `@livespec/references` for the item source type), `apps/web/src/lib/features/chat` (new), `features/dialogs`, `features/specs`, `lib/shared/components` (reference chip), `lib/server/composition`, `features/dev-fixture`, `tests/journeys`, `tests/e2e`.
- APIs: new `OrchestratorService.redirectMessage`, new `ForgePort` methods, new remote functions of the chat feature.
- Dependencies: `@livespec/changes` gains the workspace dependency `@livespec/references`; no external package.
- No database schema change.
- Follow-ups: #231 (forge items indexed), #232 (`shaping` reference kind), #233 (durable docs items indexed), #234 (remaining widget cards).
