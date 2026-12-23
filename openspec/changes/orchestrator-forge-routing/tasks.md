## 1. Named issues and links in the routing log

Blocked by: none

- [x] 1.1 Validate and store `issues` on routing records and redirects (`inputs` › Routing records, Routing redirects)
- [x] 1.2 Store and update issue links in the routing's transaction, with `keepLinks` (`inputs` › Routing issue links)
- [x] 1.3 Enqueue one `routing.issue-link` effect per link added or removed (`inputs` › Routing issue link effects)
- [x] 1.4 Read the issue links of a project by change (`inputs` › Change issue links read)

## 2. Later sources of a Shaping session

Blocked by: none

- [x] 2.1 Read a Shaping's stored sources with their sequence numbers, and store a source that returns to an earlier version (`shaping` › Stored sources read, Adding sources)
- [x] 2.2 Number the context key and send later sources once (`session-pool` › Shaping session context, Later sources of a Shaping session, Failed source delivery)
- [x] 2.3 Give source texts and ensure the session when sources are added (`composition-root` › Shaping source text, Shaping source Input class, Shaping session context text, Shaping sessions wiring)
- [x] 2.4 Keep issue titles and related issues inside data blocks (`composition-root` › Shaping session context text)

## 3. Shape sources read from the forge

Blocked by: none

- [x] 3.1 Move `cutText` to `@livespec/contracts`
- [x] 3.2 Build the message, issue and pull request sources from the project forge (`orchestrator` › Sources of a shaped message, Source of a forge item, Reference source of a forge item, Version of a forge source, Forge failures while shaping, Limits of the forge read, Forge read of a repeated routing)
- [x] 3.3 Use them in the routing tool with `tags`, in the user redirect and in thread replies (`orchestrator` › Shape routing, Routing tool, Thread replies, User redirect effects)
- [x] 3.4 Give the orchestrator the project forge in the composition root (`composition-root` › Issue link wiring)

## 4. Named issues on every routing path

Blocked by: 1, 3

- [x] 4.1 Accept `issues` in `route_message` and store them for every decision (`orchestrator` › Named issues of a message, Attach routing, Routing once)
- [x] 4.2 Carry the current issues over on redirects and keep the links of a closed change (`orchestrator` › Named issues of a message routed again, Links of a message routed elsewhere)
- [x] 4.3 Make an issue that is not named a `reference` source (`orchestrator` › Source of a forge item)

## 5. Issue labels, merged issues and the board

Blocked by: 4

- [x] 5.1 Remember the labels the application added (`orchestrator` › Limits of the issue label)
- [x] 5.2 Reconcile the label of a linked issue (`orchestrator` › Issue label of a linked change, Limits of the issue label, Issue label logs)
- [x] 5.3 Merge the issues of a change from both sources and wire the label effect (`composition-root` › Issue link wiring)
- [x] 5.4 Name the issues in the project status (`orchestrator` › Project status for the orchestrator, `mcp-server` › Status tool)
- [x] 5.5 Show linked issues on the board and update it when a message is routed (`ui-board` › Change row details, Board updates live)
- [x] 5.6 Record the user journey of a linked issue on the board

## 6. Skills and design documents

Blocked by: 4

- [x] 6.1 Update the routing, working and shaping skills and the prompt set version (`role-prompts` › Core livespec skills)
- [x] 6.2 Update the workbench design documents
