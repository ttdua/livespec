declare global {
  namespace App {
    interface Locals {
      scope: import("@livespec/di").Scope;
      /** Set by `reportServerError` when kit turns a remote call's failure into a 200 JSON body. */
      remoteFailure?: { status: number };
    }
    interface PageState {
      /** Set by the dialog stack on entries it pushes: dialogs pushed by this tab up to here. */
      dialogsPushed?: number;
    }
  }
}

export {};
