import { describe, expect, test } from "bun:test";
import { renderPageHead } from "../src/page-head.ts";
import type { TelemetrySettings } from "../src/settings.ts";

const settings: TelemetrySettings = {
  dsn: "https://k@o.ingest.sentry.io/1",
  environment: "dev",
  release: undefined,
  tracesSampleRate: 1,
  logs: true,
};
const trace = { "sentry-trace": "a".repeat(32) + "-" + "b".repeat(16) + "-1", baggage: "k=v" };

describe("renderPageHead", () => {
  test("holds the JSON script and both meta tags", () => {
    const head = renderPageHead(settings, trace);
    const m = /<script type="application\/json" id="livespec-telemetry">(.*?)<\/script>/s.exec(
      head,
    );
    expect(JSON.parse(m?.[1] ?? "")).toEqual({
      dsn: settings.dsn,
      environment: "dev",
      tracesSampleRate: 1,
      logs: true,
    });
    expect(head).toContain(`<meta name="sentry-trace" content="${trace["sentry-trace"]}">`);
    expect(head).toContain('<meta name="baggage" content="k=v">');
  });

  test("page config escapes <", () => {
    const head = renderPageHead({ ...settings, environment: "</script>" }, {});
    const body = head.replace(/^<script[^>]*>/, "");
    expect(body.indexOf("</script>")).toBe(body.lastIndexOf("</script>"));
    expect(head).toContain("\\u003c/script>");
  });

  test("meta attribute values are HTML-escaped", () => {
    const head = renderPageHead(settings, { baggage: 'a"><b>&' });
    expect(head).toContain('content="a&quot;&gt;&lt;b&gt;&amp;"');
  });

  test("omits meta tags without trace data", () => {
    expect(renderPageHead(settings, {})).not.toContain("<meta");
  });
});
