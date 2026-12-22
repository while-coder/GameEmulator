use std::{
    borrow::Cow,
    fs::{self, File, OpenOptions},
    io::{self, Read, Seek, SeekFrom, Write},
    path::Path,
    time::Duration,
};
use tauri::{
    ipc::{InvokeBody, Request, Response},
    AppHandle, Manager,
};

const CHUNK: usize = 1024 * 1024;
const PREFIX: usize = 36;
const MAX_ROM: u64 = (2 << 30) + CHUNK as u64;

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "无效的游戏存储请求")
}

fn hex(key: &str, size: usize) -> bool {
    key.len() == size
        && key
            .bytes()
            .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

fn number<T: std::str::FromStr>(value: &str) -> io::Result<T> {
    value.parse().map_err(|_| invalid())
}

fn read_header(file: &mut File) -> io::Result<Vec<u8>> {
    let mut prefix = [0; PREFIX];
    file.read_exact(&mut prefix)?;
    let length = u32::from_be_bytes(prefix[32..].try_into().unwrap()) as usize;
    if !(1..=CHUNK - PREFIX).contains(&length) {
        return Err(invalid());
    }
    let mut header = vec![0; PREFIX + length];
    header[..PREFIX].copy_from_slice(&prefix);
    file.read_exact(&mut header[PREFIX..])?;
    Ok(header)
}

fn remove(path: &Path) -> io::Result<()> {
    match fs::remove_file(path) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        result => result,
    }
}

fn list(directory: &Path, extension: &str) -> io::Result<Vec<u8>> {
    let mut headers = Vec::new();
    let entries = match fs::read_dir(directory) {
        Ok(entries) => entries,
        Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(b"[]".to_vec()),
        Err(error) => return Err(error),
    };
    for entry in entries {
        let entry = entry?;
        let path = entry.path();
        if path.extension().is_some_and(|ext| ext == "part") {
            if entry
                .metadata()?
                .modified()?
                .elapsed()
                .is_ok_and(|age| age > Duration::from_secs(86400))
            {
                let _ = remove(&path);
            }
        } else if path.extension().is_some_and(|ext| ext == extension) {
            match File::open(path) {
                Ok(mut file) => {
                    if let Ok(header) = read_header(&mut file) {
                        if let Ok(value) =
                            serde_json::from_slice::<serde_json::Value>(&header[PREFIX..])
                        {
                            headers.push(value);
                        }
                    }
                }
                Err(error) if error.kind() == io::ErrorKind::NotFound => {}
                Err(error) => return Err(error),
            }
        }
    }
    serde_json::to_vec(&headers).map_err(io::Error::other)
}

fn serve(root: &Path, method: &str, path: &str, data: &[u8]) -> io::Result<Vec<u8>> {
    let path = path.strip_prefix("/native/roms/").ok_or_else(invalid)?;
    let (system, path) = path.split_once('/').ok_or_else(invalid)?;
    if !matches!(system, "nes" | "arcade" | "gba" | "sfc" | "ps1" | "psp") {
        return Err(invalid());
    }
    let (store, rest) = path.split_once('/').unwrap_or((path, ""));
    let extension = match store {
        "roms" => "rom",
        "saver" => "sav",
        "catalog" => "catalog",
        "covers" => "cover",
        _ => return Err(invalid()),
    };
    let directory = root.join(format!("{system}-library")).join(store);
    if method == "GET" && rest.is_empty() {
        return list(&directory, extension);
    }
    let parts: Vec<_> = rest.split('/').collect();
    let (key, operation) = parts.split_first().ok_or_else(invalid)?;
    if !hex(key, 64) || data.len() > CHUNK {
        return Err(invalid());
    }
    let saved = directory.join(format!("{key}.{extension}"));
    let staged = |revision: &str| directory.join(format!("{key}-{revision}.part"));
    match (method, operation) {
        ("GET", ["header"]) => match File::open(saved) {
            Ok(mut file) => return read_header(&mut file),
            Err(error) if error.kind() == io::ErrorKind::NotFound => return Ok(Vec::new()),
            Err(error) => return Err(error),
        },
        ("GET", ["read", revision, offset, length]) if hex(revision, 32) => {
            let offset: u64 = number(offset)?;
            let length: usize = number(length)?;
            if length > CHUNK || offset > MAX_ROM {
                return Err(invalid());
            }
            let mut file = File::open(saved)?;
            let mut version = [0; 32];
            file.read_exact(&mut version)?;
            if version != revision.as_bytes() {
                return Err(invalid());
            }
            file.seek(SeekFrom::Start(offset))?;
            let mut bytes = vec![0; length];
            file.read_exact(&mut bytes)?;
            return Ok(bytes);
        }
        ("POST", ["upload", revision, offset]) if hex(revision, 32) => {
            let offset: u64 = number(offset)?;
            if data.is_empty() || offset > MAX_ROM - data.len() as u64 {
                return Err(invalid());
            }
            let path = staged(revision);
            let mut file = if offset == 0 {
                if !data.starts_with(revision.as_bytes()) {
                    return Err(invalid());
                }
                fs::create_dir_all(&directory)?;
                OpenOptions::new().write(true).create_new(true).open(path)?
            } else {
                OpenOptions::new().append(true).open(path)?
            };
            if file.metadata()?.len() != offset {
                return Err(invalid());
            }
            file.write_all(data)?;
        }
        ("POST", ["commit", revision, length]) if hex(revision, 32) => {
            let length: u64 = number(length)?;
            let path = staged(revision);
            let mut file = OpenOptions::new().read(true).write(true).open(&path)?;
            let header = read_header(&mut file)?;
            let value: serde_json::Value =
                serde_json::from_slice(&header[PREFIX..]).map_err(io::Error::other)?;
            let files = value["files"].as_array().ok_or_else(invalid)?;
            let total = files.iter().try_fold(header.len() as u64, |total, file| {
                total
                    .checked_add(file["size"].as_u64().ok_or_else(invalid)?)
                    .ok_or_else(invalid)
            })?;
            if length > MAX_ROM || total != length || file.metadata()?.len() != length {
                return Err(invalid());
            }
            file.sync_all()?;
            drop(file);
            fs::rename(path, saved)?;
        }
        ("POST", ["discard", revision]) if hex(revision, 32) => remove(&staged(revision))?,
        ("POST", ["remove"]) => remove(&saved)?,
        _ => return Err(invalid()),
    }
    Ok(Vec::new())
}

#[tauri::command]
pub async fn rom_storage_request(app: AppHandle, request: Request<'_>) -> Result<Response, String> {
    let header = |name| {
        request
            .headers()
            .get(name)
            .and_then(|value| value.to_str().ok())
            .ok_or_else(|| invalid().to_string())
    };
    let body = match request.body() {
        InvokeBody::Raw(bytes) => Cow::Borrowed(bytes.as_slice()),
        // Tauri can fall back to a JSON array when the WebView blocks its binary IPC scheme.
        InvokeBody::Json(value) => {
            let bytes = value
                .as_array()
                .filter(|bytes| bytes.len() <= CHUNK)
                .ok_or_else(|| invalid().to_string())?;
            Cow::Owned(
                bytes
                    .iter()
                    .map(|value| {
                        value
                            .as_u64()
                            .and_then(|byte| u8::try_from(byte).ok())
                            .ok_or_else(invalid)
                    })
                    .collect::<io::Result<Vec<_>>>()
                    .map_err(|error| error.to_string())?,
            )
        }
    };
    let root = app
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    serve(&root, header("x-rom-method")?, header("x-rom-path")?, &body)
        .map(Response::new)
        .map_err(|error| error.to_string())
}

#[cfg(test)]
mod tests {
    use super::{serve, CHUNK, PREFIX};

    fn test_directory() -> std::path::PathBuf {
        std::env::temp_dir().join(format!(
            "gameemulator-rom-storage-{}-{:?}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ))
    }

    #[test]
    fn multi_file_rom_is_only_visible_after_commit() {
        let root = test_directory();
        let path = format!("/native/roms/ps1/roms/{}", "a".repeat(64));
        let revision = "b".repeat(32);
        let request = |method, suffix: &str, body: &[u8]| {
            serve(&root, method, &format!("{path}/{suffix}"), body)
        };
        let header = format!(
            r#"{{"metadata":{{"name":"Test disc"}},"files":[{{"size":3}},{{"size":{CHUNK}}}]}}"#
        );
        let mut bundle = revision.as_bytes().to_vec();
        bundle.extend((header.len() as u32).to_be_bytes());
        bundle.extend(header.as_bytes());
        bundle.extend(b"CUE");
        bundle.extend(vec![0xc3; CHUNK]);

        request("POST", &format!("upload/{revision}/0"), &bundle[..CHUNK]).unwrap();
        assert!(request("GET", "header", &[]).unwrap().is_empty());
        let commit = format!("commit/{revision}/{}", bundle.len());
        assert!(request("POST", &commit, &[]).is_err());

        request(
            "POST",
            &format!("upload/{revision}/{CHUNK}"),
            &bundle[CHUNK..],
        )
        .unwrap();
        request("POST", &commit, &[]).unwrap();
        assert_eq!(
            request("GET", "header", &[]).unwrap()[PREFIX..],
            *header.as_bytes()
        );
        let list = serve(&root, "GET", "/native/roms/ps1/roms", &[]).unwrap();
        assert_eq!(
            serde_json::from_slice::<serde_json::Value>(&list).unwrap(),
            serde_json::from_str::<serde_json::Value>(&format!("[{header}]")).unwrap()
        );
        let offset = PREFIX + header.len();
        assert_eq!(
            request("GET", &format!("read/{revision}/{offset}/3"), &[]).unwrap(),
            b"CUE"
        );
        assert!(request("GET", &format!("read/{}/{offset}/3", "c".repeat(32)), &[]).is_err());

        request("POST", "remove", &[]).unwrap();
        assert!(request("GET", "header", &[]).unwrap().is_empty());
        std::fs::remove_dir_all(root).unwrap();
    }

    #[test]
    fn stores_use_platform_directories() {
        let root = test_directory();
        let key = "a".repeat(64);
        let revision = "b".repeat(32);
        let header = br#"{"metadata":{"key":"same"},"files":[{"size":1}]}"#;

        for (system, store, extension, value) in [
            ("nes", "saver", "sav", b'S'),
            ("nes", "catalog", "catalog", b'C'),
            ("arcade", "saver", "sav", b'A'),
            ("arcade", "covers", "cover", b'I'),
        ] {
            let path = format!("/native/roms/{system}/{store}/{key}");
            let mut record = revision.as_bytes().to_vec();
            record.extend((header.len() as u32).to_be_bytes());
            record.extend(header);
            record.push(value);
            serve(
                &root,
                "POST",
                &format!("{path}/upload/{revision}/0"),
                &record,
            )
            .unwrap();
            serve(
                &root,
                "POST",
                &format!("{path}/commit/{revision}/{}", record.len()),
                &[],
            )
            .unwrap();
            let saved = root.join(format!("{system}-library/{store}/{key}.{extension}"));
            assert_eq!(std::fs::read(saved).unwrap(), record);
        }
        for (system, store, expected) in [
            ("nes", "saver", b'S'),
            ("nes", "catalog", b'C'),
            ("arcade", "saver", b'A'),
            ("arcade", "covers", b'I'),
        ] {
            let offset = PREFIX + header.len();
            let path = format!("/native/roms/{system}/{store}/{key}/read/{revision}/{offset}/1");
            assert_eq!(serve(&root, "GET", &path, &[]).unwrap(), [expected]);
        }

        std::fs::remove_dir_all(root).unwrap();
    }
}
