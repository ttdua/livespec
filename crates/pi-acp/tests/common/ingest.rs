//! Fake Sentry ingest: an HTTP/1.1 server on 127.0.0.1:0 accepting
//! `POST /api/<project>/envelope/` and recording every envelope item as
//! `(item header, payload)` JSON. Uses std only; one thread per run.

use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::{Arc, Mutex};

use serde_json::Value;

/// One envelope item: its header (`type`, ...) and its JSON payload.
#[derive(Debug, Clone)]
pub struct Item {
    pub header: Value,
    pub payload: Value,
}

impl Item {
    pub fn ty(&self) -> &str {
        self.header["type"].as_str().unwrap_or_default()
    }
}

pub struct FakeIngest {
    port: u16,
    requests: Arc<Mutex<Vec<String>>>,
    items: Arc<Mutex<Vec<Item>>>,
}

impl FakeIngest {
    pub fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind fake ingest");
        let port = listener.local_addr().expect("ingest address").port();
        let requests = Arc::new(Mutex::new(Vec::new()));
        let items = Arc::new(Mutex::new(Vec::new()));
        let (seen, recorded) = (Arc::clone(&requests), Arc::clone(&items));
        std::thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                let (seen, recorded) = (Arc::clone(&seen), Arc::clone(&recorded));
                std::thread::spawn(move || serve(stream, &seen, &recorded));
            }
        });
        Self {
            port,
            requests,
            items,
        }
    }

    /// A DSN whose envelope endpoint is this server (project 1).
    pub fn dsn(&self) -> String {
        format!("http://testkey@127.0.0.1:{}/1", self.port)
    }

    /// Request lines received so far (`POST /api/1/envelope/ HTTP/1.1`).
    pub fn requests(&self) -> Vec<String> {
        self.requests.lock().expect("ingest lock").clone()
    }

    pub fn items(&self) -> Vec<Item> {
        self.items.lock().expect("ingest lock").clone()
    }

    pub fn items_of(&self, ty: &str) -> Vec<Value> {
        self.items()
            .into_iter()
            .filter(|i| i.ty() == ty)
            .map(|i| i.payload)
            .collect()
    }
}

fn serve(stream: TcpStream, seen: &Mutex<Vec<String>>, recorded: &Mutex<Vec<Item>>) {
    let mut reader = BufReader::new(stream.try_clone().expect("clone ingest stream"));
    loop {
        let mut request_line = String::new();
        if reader.read_line(&mut request_line).unwrap_or(0) == 0 {
            return;
        }
        let mut content_length = 0usize;
        loop {
            let mut header = String::new();
            if reader.read_line(&mut header).unwrap_or(0) == 0 {
                return;
            }
            let header = header.trim_end();
            if header.is_empty() {
                break;
            }
            if let Some((name, value)) = header.split_once(':')
                && name.eq_ignore_ascii_case("content-length")
            {
                content_length = value.trim().parse().unwrap_or(0);
            }
        }
        let mut body = vec![0u8; content_length];
        if reader.read_exact(&mut body).is_err() {
            return;
        }
        seen.lock()
            .expect("ingest lock")
            .push(request_line.trim_end().to_owned());
        if request_line.starts_with("POST /api/") && request_line.contains("/envelope/") {
            recorded
                .lock()
                .expect("ingest lock")
                .extend(parse_envelope(&body));
        }
        let mut out = &stream;
        let reply =
            "HTTP/1.1 200 OK\r\ncontent-type: application/json\r\ncontent-length: 2\r\n\r\n{}";
        if out.write_all(reply.as_bytes()).is_err() {
            return;
        }
    }
}

/// Split an envelope body into items: a header line, then per item a
/// header line and a payload (`length` bytes, else up to the newline).
pub fn parse_envelope(body: &[u8]) -> Vec<Item> {
    let mut rest = match body.iter().position(|b| *b == b'\n') {
        Some(end) => &body[end + 1..],
        None => return Vec::new(),
    };
    let mut items = Vec::new();
    while !rest.is_empty() {
        let end = rest.iter().position(|b| *b == b'\n').unwrap_or(rest.len());
        let header: Value = match serde_json::from_slice(&rest[..end]) {
            Ok(header) => header,
            Err(_) => break,
        };
        rest = rest.get(end + 1..).unwrap_or_default();
        let len = header["length"]
            .as_u64()
            .map(|n| n as usize)
            .unwrap_or_else(|| rest.iter().position(|b| *b == b'\n').unwrap_or(rest.len()));
        let payload = serde_json::from_slice(&rest[..len.min(rest.len())]).unwrap_or(Value::Null);
        rest = rest.get(len + 1..).unwrap_or_default();
        items.push(Item { header, payload });
    }
    items
}
