use crate::core::validate_instance_folder;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;

pub const VANILLA_FPS_PRESET: &[(&str, &str)] = &[
    ("renderDistance", "4"),
    ("simulationDistance", "4"),
    ("entityDistanceScaling", "0.5"),
    ("particles", "2"),
    ("graphicsMode", "0"),
    ("ao", "false"),
    ("prioritizeChunkUpdates", "0"),
    ("biomeBlendRadius", "0"),
    ("renderClouds", "\"false\""),
    ("entityShadows", "false"),
    ("mipmapLevels", "0"),
    ("enableVsync", "false"),
    ("maxFps", "120"),
    ("glDebugVerbosity", "0"),
    ("bobView", "false"),
    ("distortionEffectsScale", "0.0"),
    ("fovEffectScale", "0.0"),
    ("screenEffectScale", "0.0"),
    ("damageTiltStrength", "0.0"),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GameOptions {
    pub gamma: f64,
    pub fov: f64,
    pub auto_jump: bool,
    pub mouse_sensitivity: f64,
    pub sound_category_master: f64,
    pub render_distance: i32,
    pub gui_scale: i32,
    pub max_fps: i32,
    pub enable_vsync: bool,
    pub mipmap_levels: i32,
    pub ao: bool,
    pub graphics_mode: i32,
    pub particles: i32,
    pub entity_shadows: bool,
    pub simulation_distance: i32,
    pub total_lines: usize,
}

impl Default for GameOptions {
    fn default() -> Self {
        Self {
            gamma: 1.0,
            fov: 0.0,
            auto_jump: false,
            mouse_sensitivity: 0.5,
            sound_category_master: 1.0,
            render_distance: 12,
            gui_scale: 0,
            max_fps: 120,
            enable_vsync: true,
            mipmap_levels: 4,
            ao: true,
            graphics_mode: 1,
            particles: 0,
            entity_shadows: true,
            simulation_distance: 12,
            total_lines: 0,
        }
    }
}

pub fn parse_options_text(content: &str) -> GameOptions {
    let mut opts = GameOptions::default();
    let lines: Vec<&str> = content.split('\n').collect();
    opts.total_lines = lines.len();

    for raw in lines {
        let line = raw.trim_end_matches('\r');
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let Some(idx) = trimmed.find(':') else {
            continue;
        };
        let key = trimmed[..idx].trim();
        let val = trimmed[idx + 1..].trim();
        match key {
            "gamma" => opts.gamma = val.parse().unwrap_or(opts.gamma),
            "fov" => opts.fov = val.parse().unwrap_or(opts.fov),
            "autoJump" => opts.auto_jump = val == "true",
            "mouseSensitivity" => opts.mouse_sensitivity = val.parse().unwrap_or(opts.mouse_sensitivity),
            "soundCategory_master" => {
                opts.sound_category_master = val.parse().unwrap_or(opts.sound_category_master)
            }
            "renderDistance" => opts.render_distance = val.parse().unwrap_or(opts.render_distance),
            "guiScale" => opts.gui_scale = val.parse().unwrap_or(opts.gui_scale),
            "maxFps" => opts.max_fps = val.parse().unwrap_or(opts.max_fps),
            "enableVsync" => opts.enable_vsync = val == "true",
            "mipmapLevels" => opts.mipmap_levels = val.parse().unwrap_or(opts.mipmap_levels),
            "ao" => opts.ao = val == "true",
            "graphicsMode" => opts.graphics_mode = val.parse().unwrap_or(opts.graphics_mode),
            "particles" => opts.particles = val.parse().unwrap_or(opts.particles),
            "entityShadows" => opts.entity_shadows = val == "true",
            "simulationDistance" => {
                opts.simulation_distance = val.parse().unwrap_or(opts.simulation_distance)
            }
            _ => {}
        }
    }
    opts
}

/// Actualiza claves especificadas en `options.txt` conservando íntegramente el orden,
/// comentarios, líneas vacías y claves desconocidas (mods, keybinds, etc.).
pub fn merge_options_text(existing: &str, updates: &[(&str, String)]) -> String {
    let mut update_map: HashMap<&str, &str> = HashMap::new();
    for (k, v) in updates {
        update_map.insert(*k, v.as_str());
    }

    let mut seen: HashSet<String> = HashSet::new();
    let mut out_lines: Vec<String> = Vec::new();

    if !existing.is_empty() {
        for raw in existing.split('\n') {
            let line = raw.trim_end_matches('\r');
            let trimmed = line.trim();
            if !trimmed.is_empty() && !trimmed.starts_with('#') {
                if let Some(idx) = trimmed.find(':') {
                    let key = trimmed[..idx].trim();
                    if let Some(new_val) = update_map.get(key) {
                        seen.insert(key.to_string());
                        out_lines.push(format!("{key}:{new_val}"));
                        continue;
                    }
                }
            }
            out_lines.push(line.to_string());
        }
    }

    for (k, v) in updates {
        if !seen.contains(*k) {
            out_lines.push(format!("{k}:{v}"));
        }
    }

    out_lines.join("\r\n")
}

fn instance_options_path(mc_dir: &Path, instance_folder: &str) -> Result<std::path::PathBuf, String> {
    let safe_inst = validate_instance_folder(instance_folder)?;
    let inst_dir = mc_dir.join("instances").join(&safe_inst);
    if !inst_dir.is_dir() {
        return Err(format!("La instancia '{safe_inst}' no existe."));
    }
    Ok(inst_dir.join("options.txt"))
}

pub fn get_game_options(mc_dir: &Path, instance_folder: &str) -> Result<GameOptions, String> {
    let opt_path = instance_options_path(mc_dir, instance_folder)?;
    if !opt_path.is_file() {
        return Ok(GameOptions::default());
    }
    let content = std::fs::read_to_string(&opt_path)
        .map_err(|e| format!("Error leyendo options.txt: {e}"))?;
    Ok(parse_options_text(&content))
}

pub fn save_game_options(
    mc_dir: &Path,
    instance_folder: &str,
    opts: &GameOptions,
) -> Result<GameOptions, String> {
    let opt_path = instance_options_path(mc_dir, instance_folder)?;
    let existing = std::fs::read_to_string(&opt_path).unwrap_or_default();
    let updates: Vec<(&str, String)> = vec![
        ("gamma", format!("{}", opts.gamma)),
        ("fov", format!("{}", opts.fov)),
        ("autoJump", if opts.auto_jump { "true" } else { "false" }.to_string()),
        ("mouseSensitivity", format!("{}", opts.mouse_sensitivity)),
        ("soundCategory_master", format!("{}", opts.sound_category_master)),
        ("renderDistance", opts.render_distance.clamp(2, 32).to_string()),
        ("guiScale", opts.gui_scale.clamp(0, 8).to_string()),
        ("maxFps", opts.max_fps.clamp(10, 260).to_string()),
        ("enableVsync", if opts.enable_vsync { "true" } else { "false" }.to_string()),
        ("mipmapLevels", opts.mipmap_levels.clamp(0, 4).to_string()),
        ("ao", if opts.ao { "true" } else { "false" }.to_string()),
        ("graphicsMode", opts.graphics_mode.clamp(0, 2).to_string()),
        ("particles", opts.particles.clamp(0, 2).to_string()),
        ("entityShadows", if opts.entity_shadows { "true" } else { "false" }.to_string()),
        ("simulationDistance", opts.simulation_distance.clamp(2, 32).to_string()),
    ];
    let merged = merge_options_text(&existing, &updates);
    std::fs::write(&opt_path, &merged)
        .map_err(|e| format!("Error guardando options.txt: {e}"))?;
    Ok(parse_options_text(&merged))
}

pub fn apply_fps_preset(mc_dir: &Path, instance_folder: &str) -> Result<GameOptions, String> {
    let opt_path = instance_options_path(mc_dir, instance_folder)?;
    let existing = std::fs::read_to_string(&opt_path).unwrap_or_default();
    let updates: Vec<(&str, String)> = VANILLA_FPS_PRESET
        .iter()
        .map(|(k, v)| (*k, (*v).to_string()))
        .collect();
    let merged = merge_options_text(&existing, &updates);
    std::fs::write(&opt_path, &merged)
        .map_err(|e| format!("Error aplicando preset FPS en options.txt: {e}"))?;
    Ok(parse_options_text(&merged))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::{SystemTime, UNIX_EPOCH};

    #[test]
    fn options_merge_preserves_unknown_keys_comments_and_order() {
        let original = concat!(
            "# Comentario mod\r\n",
            "version:3955\r\n",
            "renderDistance:12\r\n",
            "key_key.sodium.toggle:key.keyboard.u\r\n",
            "customModFlag:super_secret_value\r\n",
            "maxFps:60"
        );
        let merged = merge_options_text(
            original,
            &[
                ("renderDistance", "6".to_string()),
                ("gamma", "2.0".to_string()),
            ],
        );
        assert!(merged.contains("# Comentario mod"));
        assert!(merged.contains("version:3955"));
        assert!(merged.contains("key_key.sodium.toggle:key.keyboard.u"));
        assert!(merged.contains("customModFlag:super_secret_value"));
        assert!(merged.contains("renderDistance:6"));
        assert!(merged.contains("maxFps:60"));
        assert!(merged.contains("gamma:2.0"));
        let idx_ver = merged.find("version:3955").unwrap();
        let idx_rd = merged.find("renderDistance:6").unwrap();
        let idx_mod = merged.find("customModFlag:super_secret_value").unwrap();
        assert!(idx_ver < idx_rd && idx_rd < idx_mod);
    }

    #[test]
    fn fps_preset_updates_perf_keys_without_losing_custom_keys() {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let sandbox = std::env::temp_dir().join(format!("nebula_opts_{nanos}"));
        let inst_dir = sandbox.join("instances/Pack");
        std::fs::create_dir_all(&inst_dir).unwrap();
        std::fs::write(
            inst_dir.join("options.txt"),
            "version:3955\r\nkey_key.attack:key.mouse.left\r\nrenderDistance:16\r\n",
        )
        .unwrap();

        let opts = apply_fps_preset(&sandbox, "Pack").unwrap();
        assert_eq!(opts.render_distance, 4);
        assert_eq!(opts.mipmap_levels, 0);
        assert!(!opts.ao);
        assert!(!opts.enable_vsync);
        let raw = std::fs::read_to_string(inst_dir.join("options.txt")).unwrap();
        assert!(raw.contains("version:3955"));
        assert!(raw.contains("key_key.attack:key.mouse.left"));
        assert!(raw.contains("renderClouds:\"false\""));

        let _ = std::fs::remove_dir_all(&sandbox);
    }
}
