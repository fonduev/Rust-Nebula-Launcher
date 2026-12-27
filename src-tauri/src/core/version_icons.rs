use crate::core::manifest::validate_version_id;
use crate::core::zip_extract::read_first_matching_zip_entry_from_file;
use base64::engine::general_purpose::STANDARD as BASE64_STD;
use base64::Engine;
use std::fs;
use std::path::{Path, PathBuf};

const PNG_MAGIC: &[u8; 8] = b"\x89PNG\r\n\x1a\n";
const MAX_CACHED_ICON_BYTES: u64 = 512 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct VersionEraInfo {
    pub label: String,
    pub color_hex: String,
    pub candidates: Vec<&'static str>,
}

fn parse_mc_tuple(mc_version: &str) -> (u32, u32, u32) {
    let clean = mc_version.trim();
    let mut parts = clean.split(['.', '-', '_']);
    let major = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let minor = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    let patch = parts.next().and_then(|s| s.parse().ok()).unwrap_or(0);
    (major, minor, patch)
}

/// Mapea una versión de Minecraft a su actualización mayor y a las rutas de textura
/// representativas dentro del `.jar` del cliente (priorizando `assets/minecraft/icons/`).
pub fn version_era_info(mc_version: &str) -> VersionEraInfo {
    let (major, minor, patch) = parse_mc_tuple(mc_version);

    let (label, color_hex, mut specific): (&str, &str, Vec<&'static str>) = if major >= 26 {
        (
            "Wilderness Bound",
            "#38bdf8",
            vec![
                "assets/minecraft/textures/item/diamond_spear.png",
                "assets/minecraft/textures/item/abandoned_camp_map.png",
                "assets/minecraft/textures/item/wildflowers.png",
                "assets/minecraft/textures/block/creaking_heart.png",
            ],
        )
    } else if major == 1 && minor == 21 && patch >= 11 {
        (
            "Mounts of Mayhem",
            "#06b6d4",
            vec![
                "assets/minecraft/textures/item/nautilus_shell.png",
                "assets/minecraft/textures/item/diamond_spear.png",
                "assets/minecraft/textures/item/copper_spear.png",
                "assets/minecraft/textures/item/mace.png",
            ],
        )
    } else if major == 1 && minor == 21 && patch >= 4 {
        (
            "The Garden Awakens",
            "#fb923c",
            vec![
                "assets/minecraft/textures/item/resin_brick.png",
                "assets/minecraft/textures/block/creaking_heart.png",
                "assets/minecraft/textures/item/wildflowers.png",
                "assets/minecraft/textures/item/mace.png",
            ],
        )
    } else if major == 1 && minor == 21 {
        (
            "Tricky Trials",
            "#f59e0b",
            vec![
                "assets/minecraft/textures/item/mace.png",
                "assets/minecraft/textures/item/trial_key.png",
                "assets/minecraft/textures/item/breeze_rod.png",
            ],
        )
    } else if major == 1 && minor == 20 {
        (
            "Trails & Tales",
            "#f472b6",
            vec![
                "assets/minecraft/textures/block/cherry_sapling.png",
                "assets/minecraft/textures/item/brush.png",
                "assets/minecraft/textures/item/sniffer_egg.png",
            ],
        )
    } else if major == 1 && minor == 19 {
        (
            "The Wild Update",
            "#14b8a6",
            vec![
                "assets/minecraft/textures/item/echo_shard.png",
                "assets/minecraft/textures/block/sculk_catalyst_side.png",
            ],
        )
    } else if major == 1 && (minor == 17 || minor == 18) {
        (
            "Caves & Cliffs",
            "#a78bfa",
            vec![
                "assets/minecraft/textures/item/amethyst_shard.png",
                "assets/minecraft/textures/item/spyglass.png",
                "assets/minecraft/textures/item/raw_copper.png",
            ],
        )
    } else if major == 1 && minor == 16 {
        (
            "Nether Update",
            "#ef4444",
            vec![
                "assets/minecraft/textures/item/netherite_ingot.png",
                "assets/minecraft/textures/item/netherite_pickaxe.png",
            ],
        )
    } else if major == 1 && minor == 15 {
        (
            "Buzzy Bees",
            "#eab308",
            vec![
                "assets/minecraft/textures/item/honeycomb.png",
                "assets/minecraft/textures/item/honey_bottle.png",
            ],
        )
    } else if major == 1 && minor == 14 {
        (
            "Village & Pillage",
            "#84cc16",
            vec![
                "assets/minecraft/textures/item/crossbow_standby.png",
                "assets/minecraft/textures/item/sweet_berries.png",
            ],
        )
    } else if major == 1 && minor == 13 {
        (
            "Update Aquatic",
            "#0ea5e9",
            vec![
                "assets/minecraft/textures/item/trident.png",
                "assets/minecraft/textures/item/heart_of_the_sea.png",
            ],
        )
    } else if major == 1 && minor == 12 {
        (
            "World of Color",
            "#e879f9",
            vec!["assets/minecraft/textures/item/totem_of_undying.png"],
        )
    } else if major == 1 && (9..=11).contains(&minor) {
        (
            "Combat & Exploration",
            "#818cf8",
            vec![
                "assets/minecraft/textures/items/elytra.png",
                "assets/minecraft/textures/items/shulker_shell.png",
            ],
        )
    } else if major == 1 && minor == 8 {
        (
            "Bountiful Update",
            "#2dd4bf",
            vec![
                "assets/minecraft/textures/items/prismarine_shard.png",
                "assets/minecraft/textures/items/slime_ball.png",
            ],
        )
    } else if major == 1 && minor > 0 {
        (
            "Classic Release",
            "#4ade80",
            vec![
                "assets/minecraft/textures/items/diamond_pickaxe.png",
                "assets/minecraft/textures/blocks/grass_side.png",
            ],
        )
    } else {
        ("Minecraft", "#a855f7", vec![])
    };

    let mut candidates = vec![
        "assets/minecraft/icons/icon_32x32.png",
        "assets/minecraft/icons/icon_128x128.png",
        "assets/minecraft/icons/icon_16x16.png",
    ];
    candidates.append(&mut specific);
    candidates.push("pack.png");

    VersionEraInfo {
        label: label.to_string(),
        color_hex: color_hex.to_string(),
        candidates,
    }
}

pub fn version_icon_cache_path(data_dir: &Path, mc_version: &str) -> Result<PathBuf, String> {
    validate_version_id(mc_version)?;
    Ok(data_dir.join("version-icons").join(format!("{mc_version}.png")))
}

fn is_valid_png(bytes: &[u8]) -> bool {
    bytes.len() >= 8 && &bytes[0..8] == PNG_MAGIC
}

/// Extrae una sola vez el ícono representativo del `.jar` del cliente y lo guarda en
/// `.nebula-launcher/version-icons/<version>.png`. Si ya existe en caché, nunca lo re-extrae.
pub fn extract_and_cache_version_icon(
    mc_dir: &Path,
    data_dir: &Path,
    mc_version: &str,
) -> Option<PathBuf> {
    let cache_path = version_icon_cache_path(data_dir, mc_version).ok()?;
    if let Ok(meta) = fs::metadata(&cache_path) {
        if meta.is_file() && meta.len() > 0 && meta.len() <= MAX_CACHED_ICON_BYTES {
            return Some(cache_path);
        }
    }

    let jar_path = mc_dir
        .join("versions")
        .join(mc_version)
        .join(format!("{mc_version}.jar"));
    if !jar_path.is_file() {
        return None;
    }

    let era = version_era_info(mc_version);
    let found = read_first_matching_zip_entry_from_file(&jar_path, &era.candidates)
        .ok()
        .flatten()?;
    let (_entry_name, bytes) = found;
    if !is_valid_png(&bytes) || (bytes.len() as u64) > MAX_CACHED_ICON_BYTES {
        return None;
    }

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

pub fn load_version_icon_data_url(
    mc_dir: &Path,
    data_dir: &Path,
    mc_version: &str,
) -> Option<String> {
    let path = extract_and_cache_version_icon(mc_dir, data_dir, mc_version)?;
    let bytes = fs::read(path).ok()?;
    if !is_valid_png(&bytes) || (bytes.len() as u64) > MAX_CACHED_ICON_BYTES {
        return None;
    }
    Some(format!("data:image/png;base64,{}", BASE64_STD.encode(bytes)))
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
        std::env::temp_dir().join(format!("nebula_vericon_{name}_{nanos}"))
    }

    fn minimal_png_bytes(marker: u8) -> Vec<u8> {
        let mut out = PNG_MAGIC.to_vec();
        out.extend_from_slice(&[0, 0, 0, 4, b'I', b'H', b'D', b'R', marker, 1, 2, 3]);
        out
    }

    #[test]
    fn extracts_signature_texture_and_prefers_icons_dir_from_jar() {
        let tmp = unique_tmp("extract");
        let ver_dir = tmp.join("versions").join("1.21.1");
        let data_dir = tmp.join(".nebula-launcher");
        fs::create_dir_all(&ver_dir).unwrap();

        let mace_png = minimal_png_bytes(0x42);
        let jar = build_zip_bytes(&[
            ZipWriteEntry {
                path: "pack.png".to_string(),
                data: minimal_png_bytes(0x11),
            },
            ZipWriteEntry {
                path: "assets/minecraft/textures/item/mace.png".to_string(),
                data: mace_png.clone(),
            },
        ])
        .unwrap();
        fs::write(ver_dir.join("1.21.1.jar"), jar).unwrap();

        let cached = extract_and_cache_version_icon(&tmp, &data_dir, "1.21.1").unwrap();
        assert_eq!(cached, data_dir.join("version-icons").join("1.21.1.png"));
        assert_eq!(fs::read(&cached).unwrap(), mace_png);

        let url = load_version_icon_data_url(&tmp, &data_dir, "1.21.1").unwrap();
        assert!(url.starts_with("data:image/png;base64,"));
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn falls_back_gracefully_when_jar_lacks_icon_or_is_corrupt() {
        let tmp = unique_tmp("fallback");
        let ver_no_icon = tmp.join("versions").join("1.20.1");
        let ver_corrupt = tmp.join("versions").join("1.18.2");
        let data_dir = tmp.join(".nebula-launcher");
        fs::create_dir_all(&ver_no_icon).unwrap();
        fs::create_dir_all(&ver_corrupt).unwrap();

        let empty_jar = build_zip_bytes(&[ZipWriteEntry {
            path: "README.txt".to_string(),
            data: b"no icons here".to_vec(),
        }])
        .unwrap();
        fs::write(ver_no_icon.join("1.20.1.jar"), empty_jar).unwrap();
        fs::write(ver_corrupt.join("1.18.2.jar"), b"not-a-valid-zip").unwrap();

        assert!(extract_and_cache_version_icon(&tmp, &data_dir, "1.20.1").is_none());
        assert!(extract_and_cache_version_icon(&tmp, &data_dir, "1.18.2").is_none());
        assert_eq!(version_era_info("1.20.1").label, "Trails & Tales");
        assert_eq!(version_era_info("1.18.2").label, "Caves & Cliffs");
        assert_eq!(version_era_info("1.17.1").label, "Caves & Cliffs");
        assert_eq!(version_era_info("1.21.11").label, "Mounts of Mayhem");
        assert_eq!(version_era_info("26.3").label, "Wilderness Bound");
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn cache_is_not_regenerated_when_already_exists() {
        let tmp = unique_tmp("cache");
        let ver_dir = tmp.join("versions").join("1.21.1");
        let data_dir = tmp.join(".nebula-launcher");
        let cache_dir = data_dir.join("version-icons");
        fs::create_dir_all(&ver_dir).unwrap();
        fs::create_dir_all(&cache_dir).unwrap();

        let sentinel_png = minimal_png_bytes(0x99);
        let cache_file = cache_dir.join("1.21.1.png");
        fs::write(&cache_file, &sentinel_png).unwrap();

        let jar = build_zip_bytes(&[ZipWriteEntry {
            path: "assets/minecraft/textures/item/mace.png".to_string(),
            data: minimal_png_bytes(0x22),
        }])
        .unwrap();
        fs::write(ver_dir.join("1.21.1.jar"), jar).unwrap();

        let returned = extract_and_cache_version_icon(&tmp, &data_dir, "1.21.1").unwrap();
        assert_eq!(returned, cache_file);
        assert_eq!(
            fs::read(&cache_file).unwrap(),
            sentinel_png,
            "No debe sobrescribir el ícono ya cacheado"
        );
        let _ = fs::remove_dir_all(&tmp);
    }
}
