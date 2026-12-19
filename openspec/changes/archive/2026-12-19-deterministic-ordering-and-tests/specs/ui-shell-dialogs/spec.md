## MODIFIED Requirements

### Requirement: Keyboard shortcuts
The app SHALL offer one keyboard shortcut registry with a global scope and a scope per dialog; only global bindings and the top dialog's bindings SHALL be active. A binding without `Ctrl` or `Meta` MUST NOT fire while focus is in a text input, text area or editable element. Registering the same key twice in one scope SHALL fail. The app SHALL mark the top dialog's scope on `<html data-shortcuts-scope>` once that scope is active and has at least one binding, and SHALL remove the attribute when no dialog scope is active or the active one has no binding.

#### Scenario: Top dialog scope only
- **WHEN** two dialogs each bind `r` and the user presses `r`
- **THEN** only the top dialog's binding runs

#### Scenario: Typing does not trigger shortcuts
- **WHEN** focus is in a notes field and the user types `r`
- **THEN** no `r` binding runs and the character is typed

#### Scenario: Duplicate binding
- **WHEN** a scope registers `r` twice
- **THEN** the second registration throws

#### Scenario: Active scope is marked
- **WHEN** a dialog becomes the top dialog and its content binds `r`
- **THEN** `<html data-shortcuts-scope>` names that dialog's scope only after the binding exists, and pressing `r` then runs it

#### Scenario: Scope mark is removed
- **WHEN** the last open dialog closes
- **THEN** `<html data-shortcuts-scope>` is absent
