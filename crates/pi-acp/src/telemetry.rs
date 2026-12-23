//! Sentry telemetry configured only by the `PI_ACP_SENTRY_*` variables
//! the daemon sets at spawn (design D9). No DSN means no client.

use std::borrow::Cow;
use std::sync::Arc;
use std::time::Duration;

use sentry::protocol::{EnvelopeItem, Event, Log, LogAttribute};
use sentry::types::Dsn;
use sentry::{Client, ClientOptions, Envelope, Transport, TransportFactory, TransportOptions};
use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::scrub;

pub const DSN_VAR: &str = "PI_ACP_SENTRY_DSN";
pub const ENVIRONMENT_VAR: &str = "PI_ACP_SENTRY_ENVIRONMENT";
pub const RELEASE_VAR: &str = "PI_ACP_SENTRY_RELEASE";
pub const TRACES_SAMPLE_RATE_VAR: &str = "PI_ACP_SENTRY_TRACES_SAMPLE_RATE";
pub const LOGS_VAR: &str = "PI_ACP_SENTRY_LOGS";

/// Every telemetry variable; all are kept out of pi's environment.
pub const ENV_VARS: [&str; 5] = [
    DSN_VAR,
    ENVIRONMENT_VAR,
    RELEASE_VAR,
    TRACES_SAMPLE_RATE_VAR,
    LOGS_VAR,
];

/// Value of the `service` tag on every event, transaction and log.
pub const SERVICE: &str = "pi-acp";

/// Bound for draining queued envelopes at exit and after a panic.
const SHUTDOWN_TIMEOUT: Duration = Duration::from_millis(2000);

/// Telemetry settings read from the `PI_ACP_SENTRY_*` variables.
#[derive(Debug, Clone, PartialEq)]
pub struct Settings {
    pub dsn: Dsn,
    pub environment: String,
    pub release: Option<String>,
    pub traces_sample_rate: f32,
    pub logs: bool,
}

/// A telemetry variable holds a value that does not parse.
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[error("invalid {var}")]
pub struct InvalidVar {
    pub var: &'static str,
}

/// Read the settings; `Ok(None)` without a DSN.
///
/// # Errors
///
/// [`InvalidVar`] names the first variable whose value does not parse.
pub fn parse(env: impl Fn(&str) -> Option<String>) -> Result<Option<Settings>, InvalidVar> {
    let Some(dsn) = env(DSN_VAR).filter(|v| !v.is_empty()) else {
        return Ok(None);
    };
    let invalid = |var| InvalidVar { var };
    let dsn: Dsn = dsn.parse().map_err(|_| invalid(DSN_VAR))?;
    let traces_sample_rate = match env(TRACES_SAMPLE_RATE_VAR) {
        None => 1.0,
        Some(raw) => raw
            .parse::<f32>()
            .ok()
            .filter(|rate| (0.0..=1.0).contains(rate))
            .ok_or(invalid(TRACES_SAMPLE_RATE_VAR))?,
    };
    let logs = match env(LOGS_VAR).as_deref() {
        None | Some("true") => true,
        Some("false") => false,
        Some(_) => return Err(invalid(LOGS_VAR)),
    };
    Ok(Some(Settings {
        dsn,
        environment: env(ENVIRONMENT_VAR).unwrap_or_else(|| "production".to_owned()),
        release: env(RELEASE_VAR),
        traces_sample_rate,
        logs,
    }))
}

/// Telemetry cannot start: a variable is invalid or a scrubbing rule does not compile.
#[derive(Debug, thiserror::Error)]
pub enum StartError {
    #[error(transparent)]
    Var(#[from] InvalidVar),
    #[error(transparent)]
    Rule(#[from] scrub::InvalidRule),
}

/// Read the settings and compile the scrubbing rules; `Ok(None)` without a
/// DSN, and then `scrubber` is not called.
///
/// # Errors
///
/// [`StartError`] for an invalid variable or a rule that does not compile.
pub fn prepare(
    env: impl Fn(&str) -> Option<String>,
    scrubber: impl FnOnce() -> Result<scrub::Scrubber, scrub::InvalidRule>,
) -> Result<Option<(Settings, scrub::Scrubber)>, StartError> {
    let Some(settings) = parse(env)? else {
        return Ok(None);
    };
    Ok(Some((settings, scrubber()?)))
}

/// Keeps the client bound for the process lifetime; dropping it drains
/// the queued envelopes (bounded by the shutdown timeout).
#[must_use = "dropping the guard shuts telemetry down"]
pub struct Guard {
    client: Arc<Client>,
}

impl Drop for Guard {
    fn drop(&mut self) {
        self.client.close(Some(SHUTDOWN_TIMEOUT));
    }
}

/// Start the client on the current hub and the tracing subscriber.
pub fn init(settings: Settings, scrubber: scrub::Scrubber) -> Guard {
    use sentry::integrations::tracing::{BreadcrumbLayer, LogLayer};
    use tracing_subscriber::layer::SubscriberExt;
    use tracing_subscriber::util::SubscriberInitExt;

    let client = Arc::new(Client::from(build_options(&settings, Arc::new(scrubber))));
    sentry::Hub::main().bind_client(Some(Arc::clone(&client)));
    // `tracing` events go to Sentry only (breadcrumbs and logs), never to
    // stdout; stderr diagnostics stay plain `eprintln!`.
    let _ = tracing_subscriber::registry()
        .with(BreadcrumbLayer::new())
        .with(LogLayer::new())
        .try_init();
    Guard { client }
}

/// The final client options: SDK defaults (integrations, HTTP
/// transport), the settings re-applied over anything the SDK read from
/// the environment, and the scrubbing transport.
fn build_options(settings: &Settings, scrubber: Arc<scrub::Scrubber>) -> ClientOptions {
    let mut options = enforce_settings(
        sentry::apply_defaults(client_options(settings, Arc::clone(&scrubber))),
        settings,
    );
    let inner = options.transport.take();
    options.transport = inner.map(|inner| {
        Arc::new(ScrubbingTransportFactory { inner, scrubber }) as Arc<dyn TransportFactory>
    });
    options
}

/// Re-apply `settings` over `sentry::apply_defaults`, which reads
/// `SENTRY_RELEASE`, `SENTRY_ENVIRONMENT`, `SENTRY_DSN` and `SSL_VERIFY`
/// from the environment: pi-acp has no telemetry settings of its own.
///
/// The standard proxy variables (`HTTP_PROXY`, `HTTPS_PROXY`) that
/// `apply_defaults` also reads are kept on purpose: they describe the
/// host network, not telemetry settings.
fn enforce_settings(mut options: ClientOptions, settings: &Settings) -> ClientOptions {
    options.dsn = Some(settings.dsn.clone());
    options.environment = Some(Cow::Owned(settings.environment.clone()));
    options.release = settings.release.clone().map(Cow::Owned);
    options.accept_invalid_certs = false;
    options.send_default_pii = false;
    options
}

/// The client options for `settings`: no default PII, the `service`
/// tag, and every send hook scrubs (transactions are scrubbed by
/// [`ScrubbingTransport`], the SDK has no transaction hook).
fn client_options(settings: &Settings, scrubber: Arc<scrub::Scrubber>) -> ClientOptions {
    let logs = settings.logs;
    let event_scrubber = Arc::clone(&scrubber);
    let mut options = ClientOptions::new()
        .environment(settings.environment.clone())
        .traces_sample_rate(settings.traces_sample_rate)
        .send_default_pii(false)
        .shutdown_timeout(SHUTDOWN_TIMEOUT)
        .before_send(move |event| scrub_event(&event_scrubber, event))
        .before_send_log(move |log| logs.then(|| prepare_log(&scrubber, log)));
    options.dsn = Some(settings.dsn.clone());
    options.release = settings.release.clone().map(Cow::Owned);
    options
}

fn scrub_event(scrubber: &scrub::Scrubber, mut event: Event<'static>) -> Option<Event<'static>> {
    event.tags.insert("service".to_owned(), SERVICE.to_owned());
    scrubbed(scrubber, event)
}

fn prepare_log(scrubber: &scrub::Scrubber, mut log: Log) -> Log {
    scrubber.scrub_log(&mut log);
    log.attributes
        .insert("service".to_owned(), LogAttribute(SERVICE.into()));
    log
}

fn scrub_transaction(
    scrubber: &scrub::Scrubber,
    mut transaction: sentry::protocol::Transaction<'static>,
) -> Option<sentry::protocol::Transaction<'static>> {
    transaction
        .tags
        .insert("service".to_owned(), SERVICE.to_owned());
    scrubbed(scrubber, transaction)
}

/// Scrub `item` through its JSON form; `None` (the item is dropped,
/// never sent unscrubbed) if it does not round-trip.
fn scrubbed<T: Serialize + DeserializeOwned>(scrubber: &scrub::Scrubber, item: T) -> Option<T> {
    let mut value = serde_json::to_value(&item).ok()?;
    scrubber.scrub_value(&mut value);
    serde_json::from_value(value).ok()
}

/// Wraps the HTTP transport to scrub transactions before they leave.
struct ScrubbingTransportFactory {
    inner: Arc<dyn TransportFactory>,
    scrubber: Arc<scrub::Scrubber>,
}

impl TransportFactory for ScrubbingTransportFactory {
    fn create_transport_with_options(&self, options: TransportOptions) -> Arc<dyn Transport> {
        Arc::new(ScrubbingTransport {
            inner: self.inner.create_transport_with_options(options),
            scrubber: Arc::clone(&self.scrubber),
        })
    }
}

struct ScrubbingTransport<T: ?Sized = dyn Transport> {
    inner: Arc<T>,
    scrubber: Arc<scrub::Scrubber>,
}

impl<T: Transport + ?Sized> Transport for ScrubbingTransport<T> {
    fn send_envelope(&self, envelope: Envelope) {
        let mut out = Envelope::new().with_headers(envelope.headers().clone());
        let mut empty = true;
        for item in envelope.into_items() {
            match item {
                EnvelopeItem::Transaction(transaction) => {
                    if let Some(transaction) = scrub_transaction(&self.scrubber, *transaction) {
                        out.add_item(transaction);
                        empty = false;
                    }
                }
                other => {
                    out.add_item(other);
                    empty = false;
                }
            }
        }
        if !empty {
            self.inner.send_envelope(out);
        }
    }

    fn flush(&self, timeout: Duration) -> bool {
        self.inner.flush(timeout)
    }

    fn shutdown(&self, timeout: Duration) -> bool {
        self.inner.shutdown(timeout)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use sentry::protocol::LogLevel;
    use std::collections::HashMap;
    use std::time::SystemTime;

    const DSN: &str = "http://k@127.0.0.1:18080/1";

    fn env(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = pairs
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |k| map.get(k).cloned()
    }

    fn scrubber() -> Arc<scrub::Scrubber> {
        Arc::new(scrub::Scrubber::new().expect("shipped rules compile"))
    }

    fn settings(pairs: &[(&str, &str)]) -> Settings {
        let mut all = vec![(DSN_VAR, DSN)];
        all.extend_from_slice(pairs);
        parse(env(&all)).expect("valid settings").expect("DSN set")
    }

    #[test]
    fn no_dsn_is_off() {
        assert_eq!(parse(env(&[])), Ok(None));
        assert_eq!(
            parse(env(&[(TRACES_SAMPLE_RATE_VAR, "2"), (DSN_VAR, "")])),
            Ok(None)
        );
    }

    #[test]
    fn full_settings_parse() {
        let s = settings(&[
            (ENVIRONMENT_VAR, "dev"),
            (RELEASE_VAR, "0.3.0"),
            (TRACES_SAMPLE_RATE_VAR, "0.5"),
            (LOGS_VAR, "false"),
        ]);
        assert_eq!(s.dsn.public_key(), "k");
        assert_eq!(s.dsn.host(), "127.0.0.1");
        assert_eq!(s.dsn.project_id().to_string(), "1");
        assert_eq!(s.environment, "dev");
        assert_eq!(s.release.as_deref(), Some("0.3.0"));
        assert_eq!(s.traces_sample_rate, 0.5);
        assert!(!s.logs);
    }

    #[test]
    fn defaults_match_the_app_config() {
        let s = settings(&[]);
        assert_eq!(s.environment, "production");
        assert_eq!(s.release, None);
        assert_eq!(s.traces_sample_rate, 1.0);
        assert!(s.logs);
    }

    #[test]
    fn a_broken_rule_stops_telemetry() {
        let error = prepare(env(&[(DSN_VAR, DSN)]), || {
            scrub::Scrubber::compile(&["("], &[])
        })
        .expect_err("a broken rule stops telemetry");
        assert_eq!(error.to_string(), "invalid scrubbing rule");
    }

    #[test]
    fn an_invalid_variable_stops_telemetry() {
        let error = prepare(
            env(&[(DSN_VAR, DSN), (TRACES_SAMPLE_RATE_VAR, "2")]),
            scrub::Scrubber::new,
        )
        .expect_err("an invalid variable stops telemetry");
        assert_eq!(
            error.to_string(),
            "invalid PI_ACP_SENTRY_TRACES_SAMPLE_RATE"
        );
    }

    #[test]
    fn without_a_dsn_the_rules_are_not_compiled() {
        let started = prepare(env(&[]), || panic!("compiled"));
        assert!(matches!(started, Ok(None)), "{started:?}");
    }

    #[test]
    fn invalid_values_name_the_variable() {
        let cases = [
            (DSN_VAR, "not a dsn"),
            (TRACES_SAMPLE_RATE_VAR, "2"),
            (TRACES_SAMPLE_RATE_VAR, "-0.1"),
            (TRACES_SAMPLE_RATE_VAR, "NaN"),
            (TRACES_SAMPLE_RATE_VAR, "half"),
            (LOGS_VAR, "maybe"),
        ];
        for (var, value) in cases {
            let mut pairs = vec![(DSN_VAR, DSN), (var, value)];
            pairs.dedup_by_key(|(k, _)| *k);
            if var == DSN_VAR {
                pairs = vec![(DSN_VAR, value)];
            }
            assert_eq!(parse(env(&pairs)), Err(InvalidVar { var }), "{var}={value}");
        }
        assert_eq!(
            InvalidVar { var: LOGS_VAR }.to_string(),
            "invalid PI_ACP_SENTRY_LOGS"
        );
    }

    fn capture(settings: &Settings, f: impl FnOnce()) -> Vec<Envelope> {
        sentry::test::with_captured_envelopes_options(
            || {
                f();
                if let Some(client) = sentry::Hub::current().client() {
                    client.flush(None);
                }
            },
            client_options(settings, scrubber()),
        )
    }

    fn events(envelopes: &[Envelope]) -> Vec<Event<'static>> {
        envelopes
            .iter()
            .filter_map(|e| e.event().cloned())
            .collect()
    }

    fn logs(envelopes: &[Envelope]) -> Vec<Log> {
        envelopes
            .iter()
            .flat_map(|e| e.items())
            .filter_map(|item| match item {
                EnvelopeItem::ItemContainer(sentry::protocol::ItemContainer::Logs(logs)) => {
                    Some(logs.clone())
                }
                _ => None,
            })
            .flatten()
            .collect()
    }

    fn log(body: &str) -> Log {
        Log {
            level: LogLevel::Info,
            body: body.to_owned(),
            trace_id: None,
            timestamp: SystemTime::now(),
            severity_number: None,
            attributes: [("prompt".to_owned(), LogAttribute("secret".into()))]
                .into_iter()
                .collect(),
        }
    }

    #[test]
    fn options_carry_service_environment_and_release_only_when_set() {
        let with_release = settings(&[(ENVIRONMENT_VAR, "dev"), (RELEASE_VAR, "0.3.0")]);
        let options = client_options(&with_release, scrubber());
        assert!(!options.send_default_pii);
        assert_eq!(options.environment.as_deref(), Some("dev"));
        assert_eq!(options.release.as_deref(), Some("0.3.0"));
        assert_eq!(client_options(&settings(&[]), scrubber()).release, None);

        let sent = events(&capture(&with_release, || {
            sentry::capture_message("boom", sentry::Level::Error);
        }));
        assert_eq!(sent.len(), 1);
        assert_eq!(
            sent[0].tags.get("service").map(String::as_str),
            Some(SERVICE)
        );
        assert_eq!(sent[0].environment.as_deref(), Some("dev"));
        assert_eq!(sent[0].release.as_deref(), Some("0.3.0"));
    }

    #[test]
    fn settings_override_the_sdk_environment_defaults() {
        // What `apply_defaults` yields with SENTRY_RELEASE, SENTRY_DSN,
        // SENTRY_ENVIRONMENT and SSL_VERIFY=false in the environment.
        let mut from_env = ClientOptions::new()
            .release("9.9.9")
            .environment("other")
            .accept_invalid_certs(true);
        from_env.dsn = Some("http://x@other/2".parse().expect("dsn"));

        let unset = settings(&[(ENVIRONMENT_VAR, "dev")]);
        let options = enforce_settings(from_env.clone(), &unset);
        assert_eq!(options.release, None);
        assert_eq!(options.environment.as_deref(), Some("dev"));
        assert_eq!(options.dsn, Some(unset.dsn.clone()));
        assert!(!options.accept_invalid_certs);
        assert!(!options.send_default_pii);

        let set = settings(&[(RELEASE_VAR, "0.3.0")]);
        assert_eq!(
            enforce_settings(from_env, &set).release.as_deref(),
            Some("0.3.0")
        );
    }

    #[test]
    fn built_options_keep_settings_and_wrap_the_transport() {
        let s = settings(&[(ENVIRONMENT_VAR, "dev")]);
        let options = build_options(&s, scrubber());
        assert_eq!(options.release, None);
        assert_eq!(options.environment.as_deref(), Some("dev"));
        assert!(!options.accept_invalid_certs);
        assert!(options.transport.is_some());
        assert!(options.before_send.is_some() && options.before_send_log.is_some());
    }

    #[test]
    fn emptied_envelopes_are_not_sent() {
        let inner = sentry::test::TestTransport::new();
        let transport = ScrubbingTransport {
            inner: inner.clone(),
            scrubber: scrubber(),
        };
        transport.send_envelope(Envelope::new());
        assert!(inner.fetch_and_clear_envelopes().is_empty());
    }

    #[test]
    fn before_send_scrubs_events() {
        let sent = events(&capture(&settings(&[]), || {
            sentry::capture_message("push with token abc123", sentry::Level::Error);
        }));
        assert_eq!(sent[0].message.as_deref(), Some("push with [Filtered]"));
    }

    #[test]
    fn logs_are_scrubbed_and_tagged_when_on() {
        let sent = logs(&capture(&settings(&[]), || {
            sentry::Hub::current()
                .capture_log(log("sent ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8"));
        }));
        assert_eq!(sent.len(), 1);
        assert_eq!(sent[0].body, "sent [Filtered]");
        assert_eq!(sent[0].attributes["prompt"].0, "[Filtered]");
        assert_eq!(sent[0].attributes["service"].0, SERVICE);
    }

    #[test]
    fn logs_off_drops_logs() {
        let off = settings(&[(LOGS_VAR, "false")]);
        let sent = logs(&capture(&off, || {
            sentry::Hub::current().capture_log(log("hello"));
        }));
        assert!(sent.is_empty(), "{sent:?}");
    }

    #[test]
    fn transport_scrubs_and_tags_transactions() {
        let inner = sentry::test::TestTransport::new();
        let transport = ScrubbingTransport {
            inner: inner.clone(),
            scrubber: scrubber(),
        };
        let mut transaction = sentry::protocol::Transaction {
            name: Some("turn".into()),
            ..Default::default()
        };
        transaction.extra.insert(
            "url".into(),
            "push ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8".into(),
        );
        let mut envelope = Envelope::new();
        envelope.add_item(transaction);
        transport.send_envelope(envelope);

        let sent = inner.fetch_and_clear_envelopes();
        let Some(EnvelopeItem::Transaction(sent)) = sent[0].items().next() else {
            panic!("no transaction in {sent:?}");
        };
        assert_eq!(sent.extra["url"], "push [Filtered]");
        assert_eq!(sent.tags.get("service").map(String::as_str), Some(SERVICE));
    }
}
