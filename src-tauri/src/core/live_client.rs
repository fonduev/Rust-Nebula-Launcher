//! The client reads desired state on a worker, and reports only what actually
//! changed on the Minecraft thread. No commands, executable paths or network.
use super::workshop::{import_jar, mods_dir};
use serde::Serialize;
use std::{
    collections::BTreeMap,
    fs,
    io::Write,
    path::{Path, PathBuf},
    time::Duration,
};

const JAR: &[u8] = include_bytes!(concat!(env!("OUT_DIR"), "/nebula-client.jar"));
const NAME: &str = "nebula-client.jar";
const BUILTINS: [(&str, &str, bool); 3] = [
    ("nebula.fps", "FPS", true),
    ("nebula.xyz", "Coordenadas", false),
    ("nebula.clock", "Reloj local", false),
];

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct ClientState {
    installed: bool,
    disabled: bool,
    connected: bool,
    running: bool,
    hud: String,
    modules: Vec<Module>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct Module {
    id: String,
    title: String,
    desired: bool,
    active: Option<bool>,
}

fn valid(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b"._-".contains(&b))
}

fn paths(root: &Path, folder: &str) -> Result<(PathBuf, PathBuf), String> {
    let mods = mods_dir(root, folder)?;
    let instance = mods.parent().ok_or("Instancia inválida.")?;
    let meta: serde_json::Value = serde_json::from_slice(
        &fs::read(instance.join("instance.json")).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())?;
    let version = meta["mcVersion"].as_str().unwrap_or("");
    let major = version
        .split('.')
        .next()
        .and_then(|m| m.parse::<u32>().ok())
        .unwrap_or_default();
    if !meta["loader"]
        .as_str()
        .unwrap_or("")
        .eq_ignore_ascii_case("fabric")
        || (version != "1.21.11" && major < 26)
    {
        return Err("Se requiere Fabric para Minecraft 1.21.11 o 26.x en adelante.".into());
    }
    let dir = instance.join(".nebula-client");
    if dir.is_symlink()
        || dir.join("settings.tsv").is_symlink()
        || dir.join("session.tsv").is_symlink()
    {
        return Err("La carpeta del cliente debe pertenecer a la instancia.".into());
    }
    Ok((mods, dir))
}

fn settings(dir: &Path) -> Result<BTreeMap<String, bool>, String> {
    let file = dir.join("settings.tsv");
    if !file.exists() {
        return Ok(BTreeMap::new());
    }
    if fs::metadata(&file).map_err(|e| e.to_string())?.len() > 16384 {
        return Err("Preferencias del cliente inválidas.".into());
    }
    let data = fs::read_to_string(file).map_err(|e| e.to_string())?;
    Ok(data
        .lines()
        .filter_map(|l| {
            let (id, value) = l.split_once('\t')?;
            (valid(id) && matches!(value, "0" | "1")).then(|| (id.to_owned(), value == "1"))
        })
        .collect())
}

fn session(dir: &Path, pid: u32) -> Option<(String, Vec<(String, String, bool)>)> {
    let file = dir.join("session.tsv");
    let meta = fs::metadata(&file).ok()?;
    if meta.len() > 32768 || meta.modified().ok()?.elapsed().ok()? > Duration::from_secs(6) {
        return None;
    }
    let data = fs::read_to_string(file).ok()?;
    let mut lines = data.lines();
    let (process, hud) = lines.next()?.split_once('\t')?;
    if process.parse::<u32>().ok()? != pid || !matches!(hud, "ready" | "missing" | "unsupported") {
        return None;
    }
    let mut modules = vec![];
    for line in lines.take(64) {
        let mut parts = line.splitn(3, '\t');
        let (id, flag, title) = (parts.next()?, parts.next()?, parts.next()?);
        if !valid(id) || !matches!(flag, "1" | "0") || title.chars().count() > 80 {
            return None;
        }
        modules.push((id.into(), title.into(), flag == "1"));
    }
    Some((hud.into(), modules))
}

pub fn status(root: &Path, folder: &str, pid: Option<u32>) -> Result<ClientState, String> {
    let (mods, dir) = paths(root, folder)?;
    let installed = mods.join(NAME).is_file();
    let disabled = mods.join(format!("{NAME}.disabled")).exists()
        || mods.join(".quarantine").join(NAME).exists()
        || mods
            .join(".quarantine")
            .join(format!("{NAME}.disabled"))
            .exists();
    let wanted = settings(&dir)?;
    let mut modules: Vec<_> = BUILTINS
        .iter()
        .map(|&(id, title, default)| Module {
            id: id.into(),
            title: title.into(),
            desired: *wanted.get(id).unwrap_or(&default),
            active: None,
        })
        .collect();
    let live = pid.and_then(|p| session(&dir, p));
    let connected = live.is_some();
    let (hud, entries) = live.unwrap_or_default();
    for (id, title, value) in entries {
        if let Some(item) = modules.iter_mut().find(|m| m.id == id) {
            item.active = Some(value);
        } else {
            modules.push(Module {
                desired: *wanted.get(&id).unwrap_or(&value),
                id,
                title,
                active: Some(value),
            });
        }
    }
    Ok(ClientState {
        installed,
        disabled,
        connected,
        running: pid.is_some(),
        hud,
        modules,
    })
}

pub fn install(root: &Path, folder: &str) -> Result<ClientState, String> {
    paths(root, folder)?;
    import_jar(root, folder, NAME, JAR)?;
    status(root, folder, None)
}

pub fn set(
    root: &Path,
    folder: &str,
    pid: Option<u32>,
    id: &str,
    enable: bool,
) -> Result<ClientState, String> {
    let initial = status(root, folder, pid)?;
    if !initial.installed || !initial.modules.iter().any(|m| m.id == id) {
        return Err("El módulo no está disponible en esta instancia.".into());
    }
    let (_, dir) = paths(root, folder)?;
    let mut wanted = settings(&dir)?;
    wanted.insert(id.to_owned(), enable);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut tmp = tempfile::NamedTempFile::new_in(&dir).map_err(|e| e.to_string())?;
    for (key, value) in wanted {
        writeln!(tmp, "{key}\t{}", u8::from(value)).map_err(|e| e.to_string())?;
    }
    tmp.persist(dir.join("settings.tsv"))
        .map_err(|e| e.error.to_string())?;
    status(root, folder, pid)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn client_accepts_only_fresh_matching_sessions_and_opt_in_modules() {
        let sandbox = tempfile::tempdir().unwrap();
        let root = sandbox.path();
        let instance = root.join("instances/Test");
        fs::create_dir_all(&instance).unwrap();
        let meta = instance.join("instance.json");
        fs::write(&meta, r#"{"loader":"Fabric","mcVersion":"1.21.1"}"#).unwrap();
        assert!(install(root, "Test").is_err());
        fs::write(&meta, r#"{"loader":"Fabric","mcVersion":"1.21.11"}"#).unwrap();
        assert!(install(root, "Test").unwrap().installed);
        assert!(install(root, "Test").is_err());
        let next = set(root, "Test", None, "nebula.fps", false).unwrap();
        assert!(!next.modules[0].desired && !next.connected);
        let path = instance.join(".nebula-client/session.tsv");
        fs::write(
            &path,
            "123\tready\nnebula.fps\t1\tFPS\nexternal.hud\t0\tExample\n",
        )
        .unwrap();
        assert!(!status(root, "Test", Some(222)).unwrap().connected);
        let live = status(root, "Test", Some(123)).unwrap();
        assert!(live.connected && live.modules[0].active == Some(true) && !live.modules[0].desired);
        assert!(set(root, "Test", Some(123), "external.hud", true).is_ok());
        assert!(set(root, "Test", Some(123), "unknown", true).is_err());
        fs::File::options()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(std::time::UNIX_EPOCH)
            .unwrap();
        assert!(!status(root, "Test", Some(123)).unwrap().connected);
    }
}
