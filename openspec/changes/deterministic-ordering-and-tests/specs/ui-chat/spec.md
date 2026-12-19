## MODIFIED Requirements

### Requirement: Conversation
The conversation SHALL list the project's messages oldest at the top and newest at the bottom, open scrolled to the newest, and load the next older page when the user scrolls to the top. Each message SHALL show its author (`You` or `Orchestrator`), its time and its text with its references as chips. New messages SHALL appear without a reload; when the user is not at the bottom, a `New messages` control SHALL scroll to them. Whether the view follows a newly arrived message SHALL be decided from the scroll position of the conversation at the moment the message arrives, whether or not the app has already handled the user's latest scroll event, and the new message's own height MUST NOT count as the user leaving the bottom: a view at the bottom follows the message, a view of an empty conversation follows its first message, and a view away from the bottom MUST stay where it is and show the `New messages` control.

#### Scenario: Older messages load on scroll
- **WHEN** the project has 45 messages and the user scrolls to the top of the conversation
- **THEN** the oldest messages are shown above the ones already shown

#### Scenario: New message arrives live
- **WHEN** the chat is open and the orchestrator posts a message
- **THEN** the message appears at the bottom without a page reload

#### Scenario: New messages control
- **WHEN** the chat is scrolled up and a message is posted
- **THEN** a `New messages` control appears, and activating it scrolls to the new message

#### Scenario: Message arrives right after the user scrolls up
- **WHEN** the conversation's scroll position is away from the bottom at the moment a message arrives, and the app has not yet handled the scroll event that moved it there
- **THEN** the view does not move to the new message and the `New messages` control appears

#### Scenario: View at the bottom follows
- **WHEN** the conversation is at the bottom and a message several lines tall arrives
- **THEN** the view scrolls to the new message and no `New messages` control appears

#### Scenario: First message of an empty chat follows
- **WHEN** the chat of a project with no messages is open and a message is posted
- **THEN** the view shows the new message and no `New messages` control appears
