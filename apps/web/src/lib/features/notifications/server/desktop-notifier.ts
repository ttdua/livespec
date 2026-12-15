import type { Logger } from "@livespec/contracts";
import { escapeMarkup } from "../domain/escape.ts";
import type { CommandRunner } from "./command-runner.ts";
import type { DesktopNotification, DesktopNotifier } from "./ports.ts";

export type NotifierDeps = Readonly<{
  run: CommandRunner;
  open: (url: string) => void;
  logger: Logger;
}>;

/** Fixed AppleScript: request text only travels as argv, never inside the script. */
export const SCRIPT = `on run argv
  return display dialog ((item 1 of argv) & return & return & (item 2 of argv)) with title "livespec" buttons {"Later", "Open"} default button "Open" giving up after 120
end run`;

export const silentNotifier: DesktopNotifier = { notify: () => {} };

/** Runs a tool and opens the link when `chosen` accepts its output; failures warn once. */
function toolNotifier(
  tool: string,
  deps: NotifierDeps,
  args: (n: DesktopNotification) => readonly string[],
  chosen: (stdout: string) => boolean,
): DesktopNotifier {
  let warned = false;
  const warnOnce = (): void => {
    if (warned) return;
    warned = true;
    deps.logger.warn("desktop notification tool failed", { tool });
  };
  const openLink = (url: string): void => {
    try {
      deps.open(url);
    } catch {
      deps.logger.warn("desktop notification link failed", { tool });
    }
  };
  return {
    notify(n) {
      void deps
        .run(tool, args(n))
        .then(({ code, stdout }) => {
          if (code !== 0) warnOnce();
          else if (chosen(stdout)) openLink(n.url);
          return undefined;
        })
        .catch(warnOnce);
    },
  };
}

export function osascriptNotifier(deps: NotifierDeps): DesktopNotifier {
  return toolNotifier(
    "osascript",
    deps,
    (n) => ["-e", SCRIPT, "--", n.title, n.body],
    (stdout) => /button returned:Open, gave up:false/.test(stdout),
  );
}

export function notifySendNotifier(deps: NotifierDeps): DesktopNotifier {
  return toolNotifier(
    "notify-send",
    deps,
    (n) => [
      "--app-name=livespec",
      "--action=open=Open",
      "--wait",
      "--",
      escapeMarkup(n.title),
      escapeMarkup(n.body),
    ],
    (stdout) => stdout.trim() === "open",
  );
}

export function unsupportedNotifier(platform: string, logger: Logger): DesktopNotifier {
  let warned = false;
  return {
    notify() {
      if (warned) return;
      warned = true;
      logger.warn("desktop notifications are not supported on this platform", { platform });
    },
  };
}

export function desktopNotifierFor(o: {
  enabled: boolean;
  platform: NodeJS.Platform;
  deps: NotifierDeps;
}): DesktopNotifier {
  if (!o.enabled) return silentNotifier;
  if (o.platform === "darwin") return osascriptNotifier(o.deps);
  if (o.platform === "linux") return notifySendNotifier(o.deps);
  return unsupportedNotifier(o.platform, o.deps.logger);
}
