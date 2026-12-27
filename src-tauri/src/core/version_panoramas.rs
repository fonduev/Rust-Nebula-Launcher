use crate::core::manifest::validate_version_id;
use crate::core::zip_extract::read_first_matching_zip_entry_from_file;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use std::collections::{BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};

const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
/// Mojang incluye stubs de 69 B (1×1) en client.jar; cualquier panorama real supera ampliamente 16 KB.
const MIN_REAL_PANORAMA_BYTES: usize = 16 * 1024;
const MAX_PANORAMA_BYTES: u64 = 6 * 1024 * 1024;

const HORIZON_FACES: &[&str] = &[
    "panorama_0.png",
    "panorama_1.png",
    "panorama_2.png",
    "panorama_3.png",
];

pub fn version_panorama_cache_path(data_dir: &Path, mc_version: &str) -> Result<PathBuf, String> {
    validate_version_id(mc_version)?;
    Ok(data_dir
        .join("version-panoramas")
        .join(format!("{mc_version}.png")))
}

fn is_valid_png(bytes: &[u8]) -> bool {
    bytes.len() >= 8 && &bytes[0..8] == PNG_MAGIC
}

fn extract_best_from_jar(jar_path: &Path) -> Option<Vec<u8>> {
    if !jar_path.is_file() {
        return None;
    }
    let mut best: Option<Vec<u8>> = None;
    for face in HORIZON_FACES {
        let entry = format!("assets/minecraft/textures/gui/title/background/{face}");
        let Ok(Some((_name, bytes))) =
            read_first_matching_zip_entry_from_file(jar_path, &[entry.as_str()])
        else {
            continue;
        };
        if bytes.len() < MIN_REAL_PANORAMA_BYTES
            || (bytes.len() as u64) > MAX_PANORAMA_BYTES
            || !is_valid_png(&bytes)
        {
            continue;
        }
        if best.as_ref().map(|b| bytes.len() > b.len()).unwrap_or(true) {
            best = Some(bytes);
        }
    }
    best
}

fn extract_best_from_asset_index(mc_dir: &Path, mc_version: &str) -> Option<Vec<u8>> {
    let ver_json_path = mc_dir
        .join("versions")
        .join(mc_version)
        .join(format!("{mc_version}.json"));
    let raw_ver = fs::read_to_string(&ver_json_path).ok()?;
    let ver_val: serde_json::Value = serde_json::from_str(&raw_ver).ok()?;
    let index_id = ver_val
        .get("assetIndex")
        .and_then(|ai| ai.get("id"))
        .and_then(|id| id.as_str())?
        .trim();
    if index_id.is_empty() || index_id.contains("..") || index_id.contains('/') || index_id.contains('\\') {
        return None;
    }

    let index_path = mc_dir
        .join("assets")
        .join("indexes")
        .join(format!("{index_id}.json"));
    let raw_index = fs::read_to_string(&index_path).ok()?;
    let index_val: serde_json::Value = serde_json::from_str(&raw_index).ok()?;
    let objects = index_val.get("objects")?.as_object()?;

    let mut best: Option<(u64, PathBuf)> = None;
    for face in HORIZON_FACES {
        let key = format!("minecraft/textures/gui/title/background/{face}");
        let Some(entry) = objects.get(&key) else {
            continue;
        };
        let Some(hash) = entry.get("hash").and_then(|h| h.as_str()) else {
            continue;
        };
        let clean_hash = hash.trim().to_ascii_lowercase();
        if clean_hash.len() < 4 || !clean_hash.chars().all(|c| c.is_ascii_hexdigit()) {
            continue;
        }
        let obj_path = mc_dir
            .join("assets")
            .join("objects")
            .join(&clean_hash[0..2])
            .join(&clean_hash);
        let Ok(meta) = fs::metadata(&obj_path) else {
            continue;
        };
        let len = meta.len();
        if !meta.is_file()
            || len < (MIN_REAL_PANORAMA_BYTES as u64)
            || len > MAX_PANORAMA_BYTES
        {
            continue;
        }
        if best.as_ref().map(|(sz, _)| len > *sz).unwrap_or(true) {
            best = Some((len, obj_path));
        }
    }

    let (_, obj_path) = best?;
    let bytes = fs::read(obj_path).ok()?;
    if bytes.len() >= MIN_REAL_PANORAMA_BYTES && is_valid_png(&bytes) {
        Some(bytes)
    } else {
        None
    }
}

/// Extrae el mejor panorama de horizonte (`panorama_0..3.png`) para una versión de Minecraft
/// y lo cachea en `.nebula-launcher/version-panoramas/<version>.png`.
/// Si el caché ya existe y es válido, jamás lo regenera.
pub fn extract_and_cache_version_panorama(
    mc_dir: &Path,
    data_dir: &Path,
    mc_version: &str,
) -> Option<PathBuf> {
    let cache_path = version_panorama_cache_path(data_dir, mc_version).ok()?;
    if let Ok(meta) = fs::metadata(&cache_path) {
        if meta.is_file() && meta.len() > 0 && meta.len() <= MAX_PANORAMA_BYTES {
            return Some(cache_path);
        }
    }

    let jar_path = mc_dir
        .join("versions")
        .join(mc_version)
        .join(format!("{mc_version}.jar"));

    // 1. Intentar primero dentro del .jar del cliente (ignorando stubs de 69 B de Mojang)
    // 2. Si el .jar solo trae stubs (versiones modernas), resolver desde assets/indexes + assets/objects
    let bytes = extract_best_from_jar(&jar_path)
        .or_else(|| extract_best_from_asset_index(mc_dir, mc_version))?;

    let parent = cache_path.parent()?;
    fs::create_dir_all(parent).ok()?;
    let tmp = parent.join(format!("{mc_version}.png.tmp"));
    fs::write(&tmp, &bytes).ok()?;
    if cache_path.exists() {
        let _ = fs::remove_file(&cache_path);
    }
    fs::rename(&tmp, &cache_path).ok()?;
    Some(cache_path)
}

pub fn load_version_panoramas_map(
    mc_dir: &Path,
    data_dir: &Path,
    mc_versions: &[String],
) -> HashMap<String, String> {
    let unique: BTreeSet<&str> = mc_versions
        .iter()
        .map(|s| s.trim())
        .filter(|s| !s.is_empty())
        .collect();

    let mut out = HashMap::new();
    for ver in unique {
        if let Some(path) = extract_and_cache_version_panorama(mc_dir, data_dir, ver) {
            if let Ok(bytes) = fs::read(path) {
                if is_valid_png(&bytes) && (bytes.len() as u64) <= MAX_PANORAMA_BYTES {
                    out.insert(
                        ver.to_string(),
                        format!("data:image/png;base64,{}", BASE64_STD.encode(bytes)),
                    );
                }
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::zip_extract::{build_zip_bytes, ZipWriteEntry};
    use std::time::{SystemTime, UNIX_EPOCH};

    fn unique_tmp(name: &str) -> PathBuf {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        std::env::temp_dir().join(format!("nebula_verpan_{name}_{nanos}"))
    }

    fn fake_real_png(size: usize, seed: u8) -> Vec<u8> {
        let mut out = vec![seed; size.max(MIN_REAL_PANORAMA_BYTES + 16)];
        out[0..8].copy_from_slice(PNG_MAGIC);
        out
    }

    fn stub_69_png() -> Vec<u8> {
        let mut out = vec![0u8; 69];
        out[0..8].copy_from_slice(PNG_MAGIC);
        out
    }

    #[test]
    fn extracts_best_horizon_panorama_from_jar_skipping_stubs() {
        let tmp = unique_tmp("jar");
        let ver_dir = tmp.join("versions").join("1.19.4");
        let data_dir = tmp.join(".nebula-launcher");
        fs::create_dir_all(&ver_dir).unwrap();

        let p1 = fake_real_png(22_000, 0x33);
        let p2 = fake_real_png(30_000, 0x77);
        let jar = build_zip_bytes(&[
            ZipWriteEntry {
                path: "assets/minecraft/textures/gui/title/background/panorama_0.png".to_string(),
                data: stub_69_png(),
            },
            ZipWriteEntry {
                path: "assets/minecraft/textures/gui/title/background/panorama_1.png".to_string(),
                data: p1,
            },
            ZipWriteEntry {
                path: "assets/minecraft/textures/gui/title/background/panorama_2.png".to_string(),
                data: p2.clone(),
            },
            ZipWriteEntry {
                path: "assets/minecraft/textures/gui/title/background/panorama_4.png".to_string(),
                data: fake_real_png(90_000, 0xAA), // cielo: se ignora
            },
        ])
        .unwrap();
        fs::write(ver_dir.join("1.19.4.jar"), jar).unwrap();

        let cached = extract_and_cache_version_panorama(&tmp, &data_dir, "1.19.4").unwrap();
        assert_eq!(cached, data_dir.join("version-panoramas").join("1.19.4.png"));
        assert_eq!(fs::read(&cached).unwrap(), p2);
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn extracts_panorama_from_asset_index_when_jar_has_69_byte_stubs() {
        let tmp = unique_tmp("index");
        let ver_dir = tmp.join("versions").join("1.21.1");
        let data_dir = tmp.join(".nebula-launcher");
        let idx_dir = tmp.join("assets").join("indexes");
        let obj_p0_dir = tmp.join("assets").join("objects").join("aa");
        let obj_p1_dir = tmp.join("assets").join("objects").join("bb");
        fs::create_dir_all(&ver_dir).unwrap();
        fs::create_dir_all(&idx_dir).unwrap();
        fs::create_dir_all(&obj_p0_dir).unwrap();
        fs::create_dir_all(&obj_p1_dir).unwrap();

        let stub_jar = build_zip_bytes(&[ZipWriteEntry {
            path: "assets/minecraft/textures/gui/title/background/panorama_0.png".to_string(),
            data: stub_69_png(),
        }])
        .unwrap();
        fs::write(ver_dir.join("1.21.1.jar"), stub_jar).unwrap();
        fs::write(
            ver_dir.join("1.21.1.json"),
            r#"{"id":"1.21.1","assetIndex":{"id":"17"}}"#,
        )
        .unwrap();

        let p0 = fake_real_png(20_000, 0x10);
        let p1 = fake_real_png(28_000, 0x20);
        fs::write(
            obj_p0_dir.join("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"),
            &p0,
        )
        .unwrap();
        fs::write(
            obj_p1_dir.join("bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"),
            &p1,
        )
        .unwrap();
        fs::write(
            idx_dir.join("17.json"),
            r#"{
                "objects": {
                    "minecraft/textures/gui/title/background/panorama_0.png": {"hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "size": 20000},
                    "minecraft/textures/gui/title/background/panorama_1.png": {"hash": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb", "size": 28000}
                }
            }"#,
        )
        .unwrap();

        let cached = extract_and_cache_version_panorama(&tmp, &data_dir, "1.21.1").unwrap();
        assert_eq!(fs::read(&cached).unwrap(), p1);
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn falls_back_when_missing_and_never_regenerates_cache() {
        let tmp = unique_tmp("cache");
        let ver_dir = tmp.join("versions").join("1.16.5");
        let data_dir = tmp.join(".nebula-launcher");
        fs::create_dir_all(&ver_dir).unwrap();
        fs::write(ver_dir.join("1.16.5.jar"), b"corrupt-jar").unwrap();
        assert!(extract_and_cache_version_panorama(&tmp, &data_dir, "1.16.5").is_none());

        let cache_dir = data_dir.join("version-panoramas");
        fs::create_dir_all(&cache_dir).unwrap();
        let cache_file = cache_dir.join("1.16.5.png");
        let sentinel = fake_real_png(18_000, 0xEE);
        fs::write(&cache_file, &sentinel).unwrap();

        let returned = extract_and_cache_version_panorama(&tmp, &data_dir, "1.16.5").unwrap();
        assert_eq!(returned, cache_file);
        assert_eq!(fs::read(&cache_file).unwrap(), sentinel);
        let _ = fs::remove_dir_all(&tmp);
    }
}
