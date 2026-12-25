## MODIFIED Requirements

### Requirement: Board updates live
While a board view is open, its rows SHALL update without a reload or polling after any event of the project of these types: `change.*`, `shaping.*`, `request.*`, `session.created`, `session.ended`, `pull-request.checks-changed`, `shipment.changed`, `verify.finished`, `unit.attempt-finished` and `message.routed`.

#### Scenario: New waiting reason appears live
- **WHEN** the Changes view is open and a request for change `auth-refresh` is opened on the server
- **THEN** the row of `auth-refresh` gains the waiting dot and moves to the top of its group without a reload

#### Scenario: Created change appears live
- **WHEN** the Changes view is open and a change is created in the project on the server
- **THEN** it appears in `Not started` without a reload

#### Scenario: Linked issue appears live
- **WHEN** the Changes view is open and a message is attached to change `per-ip-cap` naming issue #12 on the server
- **THEN** the row of `per-ip-cap` gains `#12` without a reload

#### Scenario: Shipping problem appears live
- **WHEN** the Changes view is open and the main clone of a merged change cannot be fast-forwarded on the server
- **THEN** the row of the change shows the problem without a reload
