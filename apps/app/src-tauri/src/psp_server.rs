use std::{
    collections::HashMap,
    convert::Infallible,
    sync::{
        atomic::{AtomicU64, Ordering},
        Arc, Mutex,
    },
    time::Duration,
};

use http_body_util::{combinators::UnsyncBoxBody, BodyExt, Full};
use hyper::{
    body::{Bytes, Incoming},
    header::{CONTENT_TYPE, HOST},
    server::conn::http1,
    service::service_fn,
    Method, Request, Response, StatusCode,
};
use hyper_util::rt::TokioIo;
use tauri::{AppHandle, Manager, Url};
use tokio::{
    net::TcpListener,
    sync::{oneshot, watch},
};

type Body = UnsyncBoxBody<Bytes, hyper::Error>;

// WebKit can expose crossOriginIsolated on tauri:// without starting the
// isolated process that exposes SharedArrayBuffer. Serve PSP over loopback.
pub struct PspServer {
    pub page: Url,
    _shutdown: watch::Sender<()>,
}

struct Server {
    app: AppHandle,
    host: String,
    prefix: String,
    next_id: AtomicU64,
    pending: Mutex<HashMap<u64, Relay>>,
}

struct Relay {
    upload: Option<Incoming>,
    reply: oneshot::Sender<(Incoming, oneshot::Sender<()>)>,
}

struct Pending<'a>(&'a Server, u64);

impl Drop for Pending<'_> {
    fn drop(&mut self) {
        self.0.pending.lock().unwrap().remove(&self.1);
    }
}

impl PspServer {
    pub async fn start(app: AppHandle, query: &str) -> Result<Self, String> {
        let mut random = [0u8; 24];
        getrandom::fill(&mut random).map_err(|error| error.to_string())?;
        let token = random.map(|byte| format!("{byte:02x}")).concat();
        let listener = TcpListener::bind((std::net::Ipv4Addr::LOCALHOST, 0))
            .await
            .map_err(|error| error.to_string())?;
        let host = listener
            .local_addr()
            .map_err(|error| error.to_string())?
            .to_string();
        let prefix = format!("/{token}/");
        let page = Url::parse(&format!("http://{host}{prefix}psp.html?{query}"))
            .map_err(|error| error.to_string())?;
        let server = Arc::new(Server {
            app,
            host,
            prefix,
            next_id: AtomicU64::new(1),
            pending: Mutex::default(),
        });
        let (shutdown, mut closed) = watch::channel(());
        tauri::async_runtime::spawn(async move {
            loop {
                let stream = tokio::select! {
                    connection = listener.accept() => match connection {
                        Ok((stream, _)) => stream,
                        Err(_) => break,
                    },
                    _ = closed.changed() => break,
                };
                let server = server.clone();
                let mut closed = closed.clone();
                tauri::async_runtime::spawn(async move {
                    let connection = http1::Builder::new().serve_connection(
                        TokioIo::new(stream),
                        service_fn(move |request| {
                            let server = server.clone();
                            async move { Ok::<_, Infallible>(server.handle(request).await) }
                        }),
                    );
                    tokio::select! {
                        _ = connection => {},
                        _ = closed.changed() => {},
                    }
                });
            }
        });
        Ok(Self {
            page,
            _shutdown: shutdown,
        })
    }
}

impl Server {
    async fn handle(&self, request: Request<Incoming>) -> Response<Body> {
        if request
            .headers()
            .get(HOST)
            .and_then(|host| host.to_str().ok())
            != Some(&self.host)
        {
            return status(StatusCode::NOT_FOUND);
        }
        let Some(path) = request.uri().path().strip_prefix(&self.prefix) else {
            return status(StatusCode::NOT_FOUND);
        };
        let method = request.method();
        if matches!(path, "rpc" | "close") && method == Method::POST {
            if request
                .headers()
                .get("origin")
                .and_then(|value| value.to_str().ok())
                != Some(&format!("http://{}", self.host))
            {
                return status(StatusCode::FORBIDDEN);
            }
            if path == "close" {
                if let Some(lobby) = self.app.get_webview("main") {
                    let app = self.app.clone();
                    tauri::async_runtime::spawn(async move {
                        if let Err(error) = crate::emulator_views::close_emulator(app, lobby).await
                        {
                            log::error!("无法关闭 PSP 播放器: {error}");
                        }
                    });
                    return status(StatusCode::NO_CONTENT);
                }
                return status(StatusCode::SERVICE_UNAVAILABLE);
            }
            return self.call_lobby(request.into_body()).await;
        }
        if let Some(id) = path
            .strip_prefix("relay/")
            .and_then(|id| id.parse::<u64>().ok())
        {
            // Requests are authorized by the unguessable per-player URL.
            // The lobby uses a separate origin and sends only simple requests.
            let mut response = self.relay(id, request).await;
            response
                .headers_mut()
                .insert("access-control-allow-origin", "*".parse().unwrap());
            return response;
        }
        if method != Method::GET
            || !(path == "psp.html" || path.starts_with("assets/") || path.starts_with("icons/"))
            || path.split('/').any(|part| {
                part.is_empty() || part == "." || part == ".." || part.contains(['%', '\\'])
            })
        {
            return status(StatusCode::NOT_FOUND);
        }
        let Some(asset) = self.app.asset_resolver().get(path.to_owned()) else {
            return status(StatusCode::NOT_FOUND);
        };
        Response::builder()
            .header(CONTENT_TYPE, asset.mime_type)
            .header("cross-origin-opener-policy", "same-origin")
            .header("cross-origin-embedder-policy", "require-corp")
            .header("referrer-policy", "no-referrer")
            .header("content-security-policy", "frame-ancestors 'none'")
            .body(full(asset.bytes))
            .unwrap()
    }

    async fn call_lobby(&self, upload: Incoming) -> Response<Body> {
        let Some(lobby) = self.app.get_webview("main") else {
            return status(StatusCode::SERVICE_UNAVAILABLE);
        };
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (reply, result) = oneshot::channel();
        self.pending.lock().unwrap().insert(
            id,
            Relay {
                upload: Some(upload),
                reply,
            },
        );
        let _pending = Pending(self, id);
        let url = format!(
            "http://{}{prefix}relay/{id}",
            self.host,
            prefix = self.prefix
        );
        if lobby
            .eval(format!(
                "window.__handlePspStorage?.({})",
                serde_json::to_string(&url).unwrap()
            ))
            .is_err()
        {
            return status(StatusCode::SERVICE_UNAVAILABLE);
        }
        match tokio::time::timeout(Duration::from_secs(300), result).await {
            Ok(Ok((body, sent))) => Response::new(
                body.with_trailers(async move {
                    let _ = sent.send(());
                    None
                })
                .boxed_unsync(),
            ),
            _ => status(StatusCode::GATEWAY_TIMEOUT),
        }
    }

    async fn relay(&self, id: u64, request: Request<Incoming>) -> Response<Body> {
        match *request.method() {
            Method::GET => self
                .pending
                .lock()
                .unwrap()
                .get_mut(&id)
                .and_then(|call| call.upload.take())
                .map_or_else(
                    || status(StatusCode::NOT_FOUND),
                    |body| Response::new(body.boxed_unsync()),
                ),
            Method::POST => {
                let call = self.pending.lock().unwrap().remove(&id);
                if let Some(call) = call {
                    let (sent, completed) = oneshot::channel();
                    if call.reply.send((request.into_body(), sent)).is_ok()
                        && completed.await.is_ok()
                    {
                        return status(StatusCode::NO_CONTENT);
                    }
                }
                status(StatusCode::NOT_FOUND)
            }
            _ => status(StatusCode::METHOD_NOT_ALLOWED),
        }
    }
}

fn full(bytes: impl Into<Bytes>) -> Body {
    Full::new(bytes.into())
        .map_err(|never| match never {})
        .boxed_unsync()
}

fn status(code: StatusCode) -> Response<Body> {
    Response::builder()
        .status(code)
        .body(full(Bytes::new()))
        .unwrap()
}
