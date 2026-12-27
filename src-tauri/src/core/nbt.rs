//! Lector NBT binario puro en Rust (soporta TAG_End..TAG_Long_Array y gzip vía flate2).
//! Nota: se implementa sin el crate `fastnbt` porque no está presente en la caché offline de Cargo.

use flate2::read::GzDecoder;
use std::collections::HashMap;
use std::io::Read;

const MAX_NBT_BYTES: u64 = 16 * 1024 * 1024;
const MAX_NBT_DEPTH: usize = 64;

#[derive(Debug, Clone, PartialEq)]
pub enum NbtTag {
    Byte(i8),
    Short(i16),
    Int(i32),
    Long(i64),
    Float(f32),
    Double(f64),
    ByteArray(Vec<u8>),
    String(String),
    List(Vec<NbtTag>),
    Compound(HashMap<String, NbtTag>),
    IntArray(Vec<i32>),
    LongArray(Vec<i64>),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LevelDatSummary {
    pub level_name: Option<String>,
    pub game_type: i32,
    pub hardcore: bool,
    pub last_played_ms: Option<i64>,
    pub version_name: Option<String>,
}

struct Cursor<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> Cursor<'a> {
    fn new(data: &'a [u8]) -> Self {
        Self { data, pos: 0 }
    }

    fn read_bytes(&mut self, n: usize) -> Result<&'a [u8], String> {
        let end = self
            .pos
            .checked_add(n)
            .ok_or_else(|| "Overflow leyendo NBT.".to_string())?;
        let slice = self
            .data
            .get(self.pos..end)
            .ok_or_else(|| "Archivo NBT truncado.".to_string())?;
        self.pos = end;
        Ok(slice)
    }

    fn read_u8(&mut self) -> Result<u8, String> {
        Ok(self.read_bytes(1)?[0])
    }

    fn read_i8(&mut self) -> Result<i8, String> {
        Ok(self.read_u8()? as i8)
    }

    fn read_i16(&mut self) -> Result<i16, String> {
        let b = self.read_bytes(2)?;
        Ok(i16::from_be_bytes([b[0], b[1]]))
    }

    fn read_u16(&mut self) -> Result<u16, String> {
        let b = self.read_bytes(2)?;
        Ok(u16::from_be_bytes([b[0], b[1]]))
    }

    fn read_i32(&mut self) -> Result<i32, String> {
        let b = self.read_bytes(4)?;
        Ok(i32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_i64(&mut self) -> Result<i64, String> {
        let b = self.read_bytes(8)?;
        Ok(i64::from_be_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_f32(&mut self) -> Result<f32, String> {
        let b = self.read_bytes(4)?;
        Ok(f32::from_be_bytes([b[0], b[1], b[2], b[3]]))
    }

    fn read_f64(&mut self) -> Result<f64, String> {
        let b = self.read_bytes(8)?;
        Ok(f64::from_be_bytes([
            b[0], b[1], b[2], b[3], b[4], b[5], b[6], b[7],
        ]))
    }

    fn read_string(&mut self) -> Result<String, String> {
        let len = self.read_u16()? as usize;
        let raw = self.read_bytes(len)?;
        Ok(String::from_utf8_lossy(raw).into_owned())
    }

    fn read_payload(&mut self, tag_type: u8, depth: usize) -> Result<NbtTag, String> {
        if depth > MAX_NBT_DEPTH {
            return Err("Profundidad máxima NBT excedida.".to_string());
        }
        match tag_type {
            1 => Ok(NbtTag::Byte(self.read_i8()?)),
            2 => Ok(NbtTag::Short(self.read_i16()?)),
            3 => Ok(NbtTag::Int(self.read_i32()?)),
            4 => Ok(NbtTag::Long(self.read_i64()?)),
            5 => Ok(NbtTag::Float(self.read_f32()?)),
            6 => Ok(NbtTag::Double(self.read_f64()?)),
            7 => {
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("Longitud negativa en ByteArray NBT.".to_string());
                }
                Ok(NbtTag::ByteArray(self.read_bytes(len as usize)?.to_vec()))
            }
            8 => Ok(NbtTag::String(self.read_string()?)),
            9 => {
                let elem_type = self.read_u8()?;
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("Longitud negativa en List NBT.".to_string());
                }
                let count = len as usize;
                let mut items = Vec::with_capacity(count.min(1024));
                for _ in 0..count {
                    if elem_type == 0 {
                        break;
                    }
                    items.push(self.read_payload(elem_type, depth + 1)?);
                }
                Ok(NbtTag::List(items))
            }
            10 => {
                let mut map = HashMap::new();
                loop {
                    let child_type = self.read_u8()?;
                    if child_type == 0 {
                        break;
                    }
                    let name = self.read_string()?;
                    let val = self.read_payload(child_type, depth + 1)?;
                    map.insert(name, val);
                }
                Ok(NbtTag::Compound(map))
            }
            11 => {
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("Longitud negativa en IntArray NBT.".to_string());
                }
                let mut items = Vec::with_capacity((len as usize).min(1024));
                for _ in 0..len {
                    items.push(self.read_i32()?);
                }
                Ok(NbtTag::IntArray(items))
            }
            12 => {
                let len = self.read_i32()?;
                if len < 0 {
                    return Err("Longitud negativa en LongArray NBT.".to_string());
                }
                let mut items = Vec::with_capacity((len as usize).min(1024));
                for _ in 0..len {
                    items.push(self.read_i64()?);
                }
                Ok(NbtTag::LongArray(items))
            }
            other => Err(format!("Tipo de tag NBT desconocido: {other}")),
        }
    }
}

pub fn decode_nbt_root(raw_bytes: &[u8]) -> Result<NbtTag, String> {
    let decompressed;
    let payload: &[u8] = if raw_bytes.len() >= 2 && raw_bytes[0] == 0x1F && raw_bytes[1] == 0x8B {
        let dec = GzDecoder::new(raw_bytes);
        let mut buf = Vec::new();
        dec.take(MAX_NBT_BYTES + 1)
            .read_to_end(&mut buf)
            .map_err(|e| format!("Error descomprimiendo level.dat gzip: {e}"))?;
        if buf.len() as u64 > MAX_NBT_BYTES {
            return Err("level.dat descomprimido excede el límite de 16 MB.".to_string());
        }
        decompressed = buf;
        &decompressed
    } else {
        raw_bytes
    };

    let mut cur = Cursor::new(payload);
    let root_type = cur.read_u8()?;
    if root_type != 10 {
        return Err(format!(
            "Tag raíz NBT inválido: se esperaba Compound (10), se recibió {root_type}."
        ));
    }
    let _root_name = cur.read_string()?;
    cur.read_payload(10, 0)
}

fn write_nbt_str(out: &mut Vec<u8>, s: &str) -> Result<(), String> {
    let bytes = s.as_bytes();
    if bytes.len() > u16::MAX as usize {
        return Err(format!(
            "Cadena NBT demasiado larga ({} bytes, máx. {}).",
            bytes.len(),
            u16::MAX
        ));
    }
    out.extend_from_slice(&(bytes.len() as u16).to_be_bytes());
    out.extend_from_slice(bytes);
    Ok(())
}

fn nbt_tag_id(tag: &NbtTag) -> u8 {
    match tag {
        NbtTag::Byte(_) => 1,
        NbtTag::Short(_) => 2,
        NbtTag::Int(_) => 3,
        NbtTag::Long(_) => 4,
        NbtTag::Float(_) => 5,
        NbtTag::Double(_) => 6,
        NbtTag::ByteArray(_) => 7,
        NbtTag::String(_) => 8,
        NbtTag::List(_) => 9,
        NbtTag::Compound(_) => 10,
        NbtTag::IntArray(_) => 11,
        NbtTag::LongArray(_) => 12,
    }
}

fn write_nbt_payload(out: &mut Vec<u8>, tag: &NbtTag, depth: usize) -> Result<(), String> {
    if depth > MAX_NBT_DEPTH {
        return Err("Profundidad máxima NBT excedida al serializar.".to_string());
    }
    match tag {
        NbtTag::Byte(v) => out.push(*v as u8),
        NbtTag::Short(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtTag::Int(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtTag::Long(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtTag::Float(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtTag::Double(v) => out.extend_from_slice(&v.to_be_bytes()),
        NbtTag::ByteArray(arr) => {
            out.extend_from_slice(&(arr.len() as i32).to_be_bytes());
            out.extend_from_slice(arr);
        }
        NbtTag::String(s) => write_nbt_str(out, s)?,
        NbtTag::List(items) => {
            if items.is_empty() {
                out.push(0); // TAG_End para listas vacías (convención de Minecraft)
                out.extend_from_slice(&0i32.to_be_bytes());
            } else {
                let elem_id = nbt_tag_id(&items[0]);
                out.push(elem_id);
                out.extend_from_slice(&(items.len() as i32).to_be_bytes());
                for item in items {
                    if nbt_tag_id(item) != elem_id {
                        return Err("Lista NBT inválida: contiene tipos mezclados.".to_string());
                    }
                    write_nbt_payload(out, item, depth + 1)?;
                }
            }
        }
        NbtTag::Compound(map) => {
            let mut keys: Vec<&String> = map.keys().collect();
            keys.sort();
            for key in keys {
                let val = &map[key];
                out.push(nbt_tag_id(val));
                write_nbt_str(out, key)?;
                write_nbt_payload(out, val, depth + 1)?;
            }
            out.push(0); // TAG_End
        }
        NbtTag::IntArray(arr) => {
            out.extend_from_slice(&(arr.len() as i32).to_be_bytes());
            for v in arr {
                out.extend_from_slice(&v.to_be_bytes());
            }
        }
        NbtTag::LongArray(arr) => {
            out.extend_from_slice(&(arr.len() as i32).to_be_bytes());
            for v in arr {
                out.extend_from_slice(&v.to_be_bytes());
            }
        }
    }
    Ok(())
}

/// Serializa un Compound raíz a NBT binario big-endian sin comprimir (formato de `servers.dat`).
pub fn encode_nbt_root(root_name: &str, root: &NbtTag) -> Result<Vec<u8>, String> {
    if !matches!(root, NbtTag::Compound(_)) {
        return Err("La raíz NBT para serializar debe ser un Compound.".to_string());
    }
    let mut out = Vec::new();
    out.push(10);
    write_nbt_str(&mut out, root_name)?;
    write_nbt_payload(&mut out, root, 0)?;
    Ok(out)
}

pub fn parse_level_dat(raw_bytes: &[u8]) -> Result<LevelDatSummary, String> {
    let root = decode_nbt_root(raw_bytes)?;
    let NbtTag::Compound(root_map) = root else {
        return Err("Raíz NBT no es Compound.".to_string());
    };
    let data_map = match root_map.get("Data") {
        Some(NbtTag::Compound(m)) => m,
        _ => return Err("level.dat no contiene compuesto 'Data'.".to_string()),
    };

    let level_name = match data_map.get("LevelName") {
        Some(NbtTag::String(s)) => Some(s.clone()),
        _ => None,
    };
    let game_type = match data_map.get("GameType") {
        Some(NbtTag::Int(v)) => *v,
        _ => 0,
    };
    let hardcore = match data_map.get("hardcore") {
        Some(NbtTag::Byte(v)) => *v != 0,
        _ => false,
    };
    let last_played_ms = match data_map.get("LastPlayed") {
        Some(NbtTag::Long(v)) => Some(*v),
        _ => None,
    };
    let version_name = match data_map.get("Version") {
        Some(NbtTag::Compound(ver)) => match ver.get("Name") {
            Some(NbtTag::String(s)) => Some(s.clone()),
            _ => None,
        },
        _ => None,
    };

    Ok(LevelDatSummary {
        level_name,
        game_type,
        hardcore,
        last_played_ms,
        version_name,
    })
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use flate2::write::GzEncoder;
    use flate2::Compression;
    use std::io::Write;

    fn write_nbt_str(out: &mut Vec<u8>, s: &str) {
        out.extend_from_slice(&(s.len() as u16).to_be_bytes());
        out.extend_from_slice(s.as_bytes());
    }

    pub(crate) fn build_sample_level_dat_gzip(
        level_name: &str,
        game_type: i32,
        hardcore: bool,
        last_played: i64,
        version_name: &str,
    ) -> Vec<u8> {
        let mut raw = Vec::new();
        raw.push(10); // root compound
        write_nbt_str(&mut raw, "");

        raw.push(10); // Data compound
        write_nbt_str(&mut raw, "Data");

        raw.push(8); // LevelName
        write_nbt_str(&mut raw, "LevelName");
        write_nbt_str(&mut raw, level_name);

        raw.push(3); // GameType
        write_nbt_str(&mut raw, "GameType");
        raw.extend_from_slice(&game_type.to_be_bytes());

        raw.push(1); // hardcore
        write_nbt_str(&mut raw, "hardcore");
        raw.push(if hardcore { 1 } else { 0 });

        raw.push(4); // LastPlayed
        write_nbt_str(&mut raw, "LastPlayed");
        raw.extend_from_slice(&last_played.to_be_bytes());

        raw.push(10); // Version compound
        write_nbt_str(&mut raw, "Version");
        raw.push(8);
        write_nbt_str(&mut raw, "Name");
        write_nbt_str(&mut raw, version_name);
        raw.push(0); // end Version

        raw.push(0); // end Data
        raw.push(0); // end root

        let mut enc = GzEncoder::new(Vec::new(), Compression::default());
        enc.write_all(&raw).unwrap();
        enc.finish().unwrap()
    }

    #[test]
    fn parses_gzipped_level_dat_fields() {
        let gz = build_sample_level_dat_gzip(
            "Nebula Survival",
            1,
            true,
            1_735_000_000_000,
            "1.21.1",
        );
        let parsed = parse_level_dat(&gz).unwrap();
        assert_eq!(parsed.level_name.as_deref(), Some("Nebula Survival"));
        assert_eq!(parsed.game_type, 1);
        assert!(parsed.hardcore);
        assert_eq!(parsed.last_played_ms, Some(1_735_000_000_000));
        assert_eq!(parsed.version_name.as_deref(), Some("1.21.1"));
    }
}
