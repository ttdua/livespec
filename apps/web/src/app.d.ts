declare global {
  namespace App {
    interface Locals {
      scope: import("@livespec/di").Scope;
    }
  }
}

export {};
