declare global {
  namespace App {
    interface Locals {
      scope: import("@livespec/di").Scope;
    }
    interface PageState {
      /** Set by the dialog stack on entries it pushes: dialogs pushed by this tab up to here. */
      dialogsPushed?: number;
    }
  }
}

export {};
