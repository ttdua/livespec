## Design Summary

Every request that waits for the user opens in one dialog that holds everything needed to answer it. The dialog has the same frame for every request kind. This change builds the frame, registers the `request` dialog kind and delivers the Question as the first complete kind. The other kinds add their own main view later (#53, #54, #55, #250).

Scope and acceptance criteria are settled in issue #249. This brainstorm confirms them and settles the gaps between the issue and the merged code (see "Gaps found in the merged code").

### Living specs this change builds on

- `requests`: Required context, Briefing claims linked to evidence, Content version and staleness, Only the user answers, Answering a request, Request changes and rounds, Discussion does not answer, Lists for the UI.
- `ui-shell-dialogs`: Two-panel dialog layout, Dialog kinds are registered, Dialog state is kept, Draft answers persist, Content changed banner, Interactive references, Keyboard shortcuts, Waiting-for-you badge.
- `ui-chat`: Widgets, Widget cards, Related panel.
- `ui-timelines`: Waiting requests on rows.
- `notifications`: Notification links.
- `user-journeys` and `browser-tests`: one journey per user scenario, technical checks for the rest.

### Specified requirements this change alters

- `requests` "Discussion does not answer" and `domain-contracts`: a stored discussion message publishes an event, so an open dialog can show it.
- `ui-shell-dialogs` "Content changed banner": a change that only a panel shows, such as a new discussion message, does not raise the banner.
- `notifications` "Notification links": the link opens the request's dialog. The "Not found" exception for the time without a `request` kind is removed.
- `user-journeys` "Seeding outside the agent": the allowed fixture functions gain one that stores real requests of every kind and state.

### What the user sees

```text
(example layout)
┌──────────────────────────────────────────────┬─────────────────────────┐
│ ▸ Earlier rounds (1)                         │ RELATED                 │
│ Question · per-ip-cap · Build · U3 ·         │ ▾ Spec                  │
│ asked 12m ago · blocking                     │   Per-IP cap            │
│ Which header should be trusted?              │ ▾ Work                  │
│                                              │   U3 Read client IP     │
│ WHY NOW   U3 cannot finish; U1, U2 continue  │ ▾ Code                  │
│ EVIDENCE  [Per-IP cap] [U3] [#12]            │   None                  │
│ (main view of the request kind)              │ ▾ Review                │
│ AGENT BRIEFING (advisory)                    │   None                  │
│ Nginx sets X-Real-IP [doc]                   │ ▾ Origin                │
│ X-Forwarded-For can be spoofed  unsupported  │   Issue #12             │
│ DISCUSS (does not answer)                    │ ▾ History               │
│ > why not use the socket address?            │   Round 1               │
├──────────────────────────────────────────────┤                         │
│ ○ X-Real-IP  recommended   → U3 uses it      │                         │
│ ○ X-Forwarded-For          → U3 trusts it    │                         │
│ ○ Write my own answer                        │                         │
│ Notes [            ]              [Submit]   │                         │
└──────────────────────────────────────────────┴─────────────────────────┘
```

- **Header and ask.** The kind, the subject, where it was raised (phase, unit, attempt, session), when it was asked and whether it blocks.
- **Facts before advice.** Why now, the evidence chips and the kind's main view come before the briefing. The briefing is labelled as the agent's advice, and a claim without resolving evidence is marked unsupported.
- **Evidence.** Every item is a chip that opens its dialog on top. The request below stays as it was.
- **Discussion.** The user writes to the asking agent in place. It never answers the request. On a closed request it is read-only.
- **Answer area.** It stays at the bottom. The recommended option is marked and nothing is preselected. An option that needs notes says so before the submit. A shortcut submits the form.
- **Earlier rounds** are a folded row at the top with their content, outcome and notes.
- **Related panel.** The groups are Spec, Work, Code, Review, Origin and History, always in that order. An empty group reads "None".

### What the user sees: the Question

- The candidate answers with their consequences.
- "Write my own answer" when the question allows it.
- "Answer later" on a non-blocking question, with what then happens. It closes the dialog, records nothing and keeps the draft. A blocking question shows what stays blocked instead.

### Answering

- **Only a click answers.** The answer carries the version of the content the user saw, and it is refused when that content has changed.
- **Content changed.** When the request or its evidence changes while the dialog is open, the banner appears and the answer area is disabled until the user reloads. A request answered or withdrawn elsewhere counts as changed.
- **After a reload** the draft stays. If the chosen option no longer exists, only the choice is dropped.
- **After a submit** the dialog stays open and shows the recorded answer. The request leaves `Waiting for you` and the badge drops, without a reload.
- **A refusal** keeps the input and says why.
- **A closed request** shows its outcome and offers no answer.

### Where it opens from

The chat's Request cards, the `Waiting for you` rows, request chips, the rows of a timeline, the Requests group of a change and notification links. These already point to the `request` kind and become active when it is registered.

### Gaps found in the merged code

They were found by reading the code. The tests of this change reproduce them first.

1. **A discussion message is silent.** Storing one publishes no event, so a reply would show only after the dialog is opened again. The platform rules require an event for every change a screen shows.
2. **Any version change raises the banner.** With live messages, each reply would disable the answer.
3. **Requests of other kinds already exist.** livespec already opens Shaping reviews, Stuck, Amendment and Scope decision requests, and the user has no screen to answer them.
4. **The seeded waiting request of the notification journey is not a real request.** Its dialog would still read "Not found".
5. **The issue names old commands.** Browser tests run with e2e Army only, through `task e2e:journeys:replay` and `task e2e:technical:replay`.

## Alternatives Considered

### Alternative A: The frame answers questions only
- **Approach**: Other kinds open read-only until their own change adds a main view.
- **Pros**: Nobody approves a gate before its full view exists.
- **Cons**: Shaping reviews, Stuck and Amendment requests stay unanswerable until wave 12, so their work stays blocked.
- **Why not chosen**: The evidence chips already lead to the facts, and the approved scope puts the answer form in the frame.

### Alternative B: One dialog per request kind
- **Approach**: Each kind builds its whole dialog from shared parts.
- **Pros**: Each kind is free in its layout.
- **Cons**: Staleness, drafts and "only the user answers" would be wired again in every kind, and could differ.
- **Why not chosen**: The issue asks for one frame with a seam for one main view per kind.

### Alternative C: One frame that answers every kind, with a main view seam
- **Approach**: The frame owns everything common, including the answer. A kind adds only its main view. A kind without one still opens and can be answered.
- **Pros**: The answering rules live in one place, and existing requests become answerable now.
- **Cons**: Until wave 12 a gate shows its evidence as chips, not in its own view.

## Agreed Approach

Alternative C, proposed for approval at this gate. It keeps the rules that protect an answer in one place, which B does not, and it unblocks requests that already exist, which A does not. Until a kind has its own view, the dialog says so and points to the evidence.

## Key Decisions

- **Request changes is part of the frame.** Gates offer it next to `Approve`, with required notes. The later changes state that they do not rebuild the answer form, and a gate without it could only be approved. It is not offered on a question.
- **A discussion message publishes an event.** This is a small addition to a shared contract.
- **A discussion message never disables the answer.** It does not change what the user is answering.
- **"Answer later" is offered on non-blocking questions only**, as the issue and the design table say. The example layout in the design doc shows it on a blocking question; the table wins.
- **Inline comments** are carried by the answer and its draft. Writing them on spec items comes with #53.
- **Derived effects of an option** (units reopened, gates to repeat) are not shown yet, because nothing computes them. #54 adds them for its kinds. The frame shows the consequence stored with each option.

### Known limits

- **The agent cannot reply yet.** The message reaches the agent, but its tool to reply comes with #337 (wave 13).
- **An answer to a replaced asking session** can reach nobody. #315 (wave 11) fixes the delivery; this change does not touch it.
- **Unit and finding chips do not open a dialog yet.** The unit dialog comes with #54. No open issue was found for a finding dialog.
- **Code lists pull requests only.** File excerpts and logs are not reference kinds.

## Open Questions

None.
