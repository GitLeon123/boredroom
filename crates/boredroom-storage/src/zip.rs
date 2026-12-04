use boredroom_core::BoredError;
use flate2::read::DeflateDecoder;
use flate2::write::DeflateEncoder;
use flate2::Compression;
use std::io::{Read, Write};

/// A single file entry inside a pure-Rust ZIP archive.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ZipEntry {
    pub path: String,
    pub data: Vec<u8>,
}

impl ZipEntry {
    pub fn new(path: impl Into<String>, data: Vec<u8>) -> Self {
        Self {
            path: path.into().trim_start_matches('/').to_string(),
            data,
        }
    }
}

/// Standard IEEE 802.3 CRC-32 checksum (used by ZIP archives).
pub fn crc32(bytes: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in bytes {
        crc ^= b as u32;
        for _ in 0..8 {
            let mask = (crc & 1).wrapping_neg();
            crc = (crc >> 1) ^ (0xEDB8_8320 & mask);
        }
    }
    !crc
}

/// Create a spec-compliant ZIP archive using raw DEFLATE (with automatic Store fallback).
pub fn write_zip(entries: &[ZipEntry]) -> Result<Vec<u8>, BoredError> {
    let mut out = Vec::new();
    let mut central_dir = Vec::new();

    for entry in entries {
        let name_bytes = entry.path.as_bytes();
        if name_bytes.len() > u16::MAX as usize {
            return Err(BoredError::invalid_input("ZIP entry path exceeds 65535 bytes"));
        }

        let checksum = crc32(&entry.data);
        let uncomp_len = entry.data.len() as u32;

        // Compress via raw deflate; keep Store (0) if smaller or empty.
        let mut encoder = DeflateEncoder::new(Vec::new(), Compression::default());
        encoder
            .write_all(&entry.data)
            .map_err(|e| BoredError::storage_failed(format!("ZIP deflate write error: {e}")))?;
        let deflated = encoder
            .finish()
            .map_err(|e| BoredError::storage_failed(format!("ZIP deflate finish error: {e}")))?;

        let (method, payload): (u16, &[u8]) = if !entry.data.is_empty() && deflated.len() < entry.data.len() {
            (8u16, &deflated)
        } else {
            (0u16, &entry.data)
        };
        let comp_len = payload.len() as u32;
        let local_offset = out.len() as u32;

        // Local File Header (30 bytes + filename + data)
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes()); // signature
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed (2.0)
        out.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 filename flag
        out.extend_from_slice(&method.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // mod time
        out.extend_from_slice(&0x5421u16.to_le_bytes()); // mod date
        out.extend_from_slice(&checksum.to_le_bytes());
        out.extend_from_slice(&comp_len.to_le_bytes());
        out.extend_from_slice(&uncomp_len.to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra len
        out.extend_from_slice(name_bytes);
        out.extend_from_slice(payload);

        // Central Directory File Header (46 bytes + filename)
        central_dir.extend_from_slice(&0x0201_4b50u32.to_le_bytes()); // signature
        central_dir.extend_from_slice(&20u16.to_le_bytes()); // version made by
        central_dir.extend_from_slice(&20u16.to_le_bytes()); // version needed
        central_dir.extend_from_slice(&0x0800u16.to_le_bytes()); // UTF-8 flag
        central_dir.extend_from_slice(&method.to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // mod time
        central_dir.extend_from_slice(&0x5421u16.to_le_bytes()); // mod date
        central_dir.extend_from_slice(&checksum.to_le_bytes());
        central_dir.extend_from_slice(&comp_len.to_le_bytes());
        central_dir.extend_from_slice(&uncomp_len.to_le_bytes());
        central_dir.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // extra len
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // comment len
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // disk number
        central_dir.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        central_dir.extend_from_slice(&0u32.to_le_bytes()); // external attrs
        central_dir.extend_from_slice(&local_offset.to_le_bytes());
        central_dir.extend_from_slice(name_bytes);
    }

    let cd_offset = out.len() as u32;
    let cd_size = central_dir.len() as u32;
    let count = entries.len() as u16;

    out.extend_from_slice(&central_dir);

    // End of Central Directory Record (22 bytes)
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // disk num
    out.extend_from_slice(&0u16.to_le_bytes()); // cd start disk
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&count.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_offset.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // comment len

    Ok(out)
}

fn read_u16_le(buf: &[u8], off: usize) -> Result<u16, BoredError> {
    let slice = buf
        .get(off..off + 2)
        .ok_or_else(|| BoredError::import_failed("Unexpected end of ZIP archive"))?;
    Ok(u16::from_le_bytes([slice[0], slice[1]]))
}

fn read_u32_le(buf: &[u8], off: usize) -> Result<u32, BoredError> {
    let slice = buf
        .get(off..off + 4)
        .ok_or_else(|| BoredError::import_failed("Unexpected end of ZIP archive"))?;
    Ok(u32::from_le_bytes([slice[0], slice[1], slice[2], slice[3]]))
}

/// Read all entries from a ZIP archive (supports Store and Deflate methods).
pub fn read_zip(bytes: &[u8]) -> Result<Vec<ZipEntry>, BoredError> {
    if bytes.len() < 22 {
        return Err(BoredError::import_failed("Archive is too small to be a valid ZIP file"));
    }

    // Search backwards for End of Central Directory signature 0x06054b50.
    let search_start = bytes.len().saturating_sub(65_557);
    let mut eocd_pos = None;
    for i in (search_start..=bytes.len() - 22).rev() {
        if read_u32_le(bytes, i)? == 0x0605_4b50 {
            eocd_pos = Some(i);
            break;
        }
    }
    let eocd = eocd_pos.ok_or_else(|| {
        BoredError::import_failed("Missing ZIP End-of-Central-Directory record")
    })?;

    let entry_count = read_u16_le(bytes, eocd + 10)? as usize;
    let cd_size = read_u32_le(bytes, eocd + 12)? as usize;
    let cd_offset = read_u32_le(bytes, eocd + 16)? as usize;

    if cd_offset + cd_size > bytes.len() {
        return Err(BoredError::import_failed("ZIP central directory extends past end of file"));
    }

    let mut entries = Vec::with_capacity(entry_count);
    let mut cursor = cd_offset;

    for _ in 0..entry_count {
        if read_u32_le(bytes, cursor)? != 0x0201_4b50 {
            return Err(BoredError::import_failed("Corrupt ZIP central directory signature"));
        }
        let method = read_u16_le(bytes, cursor + 10)?;
        let expected_crc = read_u32_le(bytes, cursor + 16)?;
        let comp_size = read_u32_le(bytes, cursor + 20)? as usize;
        let name_len = read_u16_le(bytes, cursor + 28)? as usize;
        let extra_len = read_u16_le(bytes, cursor + 30)? as usize;
        let comment_len = read_u16_le(bytes, cursor + 32)? as usize;
        let local_offset = read_u32_le(bytes, cursor + 42)? as usize;

        let name_slice = bytes
            .get(cursor + 46..cursor + 46 + name_len)
            .ok_or_else(|| BoredError::import_failed("ZIP entry filename out of bounds"))?;
        let path = String::from_utf8_lossy(name_slice).to_string();

        cursor += 46 + name_len + extra_len + comment_len;

        // Skip directory entries
        if path.ends_with('/') {
            continue;
        }

        if read_u32_le(bytes, local_offset)? != 0x0403_4b50 {
            return Err(BoredError::import_failed("Corrupt ZIP local file header signature"));
        }
        let local_name_len = read_u16_le(bytes, local_offset + 26)? as usize;
        let local_extra_len = read_u16_le(bytes, local_offset + 28)? as usize;
        let data_start = local_offset + 30 + local_name_len + local_extra_len;
        let comp_slice = bytes
            .get(data_start..data_start + comp_size)
            .ok_or_else(|| BoredError::import_failed("ZIP file payload out of bounds"))?;

        let data = match method {
            0 => comp_slice.to_vec(),
            8 => {
                let mut decoder = DeflateDecoder::new(comp_slice);
                let mut decoded = Vec::new();
                decoder.read_to_end(&mut decoded).map_err(|e| {
                    BoredError::import_failed(format!("ZIP deflate decompression failed: {e}"))
                })?;
                decoded
            }
            other => {
                return Err(BoredError::import_failed(format!(
                    "Unsupported ZIP compression method {other} for '{path}'"
                )));
            }
        };

        let actual_crc = crc32(&data);
        if actual_crc != expected_crc {
            return Err(BoredError::import_failed(format!(
                "CRC-32 mismatch for ZIP entry '{path}'"
            )));
        }

        entries.push(ZipEntry { path, data });
    }

    Ok(entries)
}
