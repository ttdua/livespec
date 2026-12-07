# @livespec/di

Typed dependency-injection container for livespec: tokens, a registry frozen into an app scope,
level-named scopes, and reverse-order async disposal. No dependencies, no decorators.

Only `apps/web` imports this package; features receive dependencies through the composition root.

## API

| Name                                                     | Kind                                                                                                                                               |
| -------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `token`, `Token`                                         | typed key                                                                                                                                          |
| `singleton`, `scoped`, `transient`, `value`              | binding helpers                                                                                                                                    |
| `createRegistry`, `Registry`                             | collect bindings, then `build()`                                                                                                                   |
| `Scope`, `Resolver`, `ScopeLevel`, `Disposer`, `Binding` | runtime types                                                                                                                                      |
| `DiError` and subclasses                                 | `DuplicateBindingError`, `RegistryFrozenError`, `MissingBindingError`, `CycleError`, `ScopeMismatchError`, `ScopeLevelError`, `ScopeDisposedError` |

## Example

```ts
import { createRegistry, singleton, scoped, token, value } from "@livespec/di";

const Clock = token<{ now(): number }>("Clock");
const Session = token<{ user: string }>("Session");
const Store = token<{ close(): void }>("Store");

const app = createRegistry()
  .bind(
    Clock,
    singleton(() => ({ now: () => Date.now() })),
  )
  .bind(Store, value({ close: () => {} }, { dispose: (s) => s.close() }))
  .bind(
    Session,
    scoped("request", () => ({ user: "anon" })),
  )
  .build();

const request = app.createScope("request");
const session = request.resolve(Session);
await request.dispose();
await app.dispose();
```

`singleton` lives in the app scope; `scoped("request")` lives in the nearest request scope.
Disposal runs children first, then instances in reverse creation order; `value` bindings close last.
