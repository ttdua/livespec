import type { GitAuth } from "@livespec/contracts";

const HELPER =
  '!f() { echo "username=$LIVESPEC_GIT_USERNAME"; echo "password=$LIVESPEC_GIT_TOKEN"; }; f';

/** Environment that makes one git command answer a credential challenge, leaving argv clean. */
export function credentialEnv(auth: GitAuth): Record<string, string> {
  return {
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: "credential.helper",
    GIT_CONFIG_VALUE_0: "",
    GIT_CONFIG_KEY_1: "credential.helper",
    GIT_CONFIG_VALUE_1: HELPER,
    LIVESPEC_GIT_USERNAME: auth.username,
    LIVESPEC_GIT_TOKEN: auth.token,
  };
}

export function redact(text: string, auth?: GitAuth): string {
  if (auth === undefined || auth.token === "") return text;
  return text.split(auth.token).join("***");
}
