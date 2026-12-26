//! Windows DPAPI helpers. Secrets are encrypted for the current Windows user and stored as
//! base64 blobs inside the app's data file, never as plain text.

use std::ptr;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;
use windows_sys::Win32::Foundation::LocalFree;
use windows_sys::Win32::Security::Cryptography::{
    CryptProtectData, CryptUnprotectData, CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN,
};

fn blob_from_bytes(bytes: &[u8]) -> CRYPT_INTEGER_BLOB {
    CRYPT_INTEGER_BLOB {
        cbData: bytes.len() as u32,
        pbData: bytes.as_ptr() as *mut u8,
    }
}

fn take_blob(blob: CRYPT_INTEGER_BLOB) -> Vec<u8> {
    if blob.pbData.is_null() {
        return Vec::new();
    }
    let data = unsafe { std::slice::from_raw_parts(blob.pbData, blob.cbData as usize).to_vec() };
    unsafe {
        LocalFree(blob.pbData as *mut core::ffi::c_void);
    }
    data
}

fn dpapi_protect(plain: &[u8]) -> Result<Vec<u8>, String> {
    let input = blob_from_bytes(plain);
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    let ok = unsafe {
        CryptProtectData(
            &input,
            ptr::null(),
            ptr::null(),
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(format!(
            "Windows DPAPI could not encrypt the secret (error {}).",
            std::io::Error::last_os_error().raw_os_error().unwrap_or(0)
        ));
    }
    Ok(take_blob(output))
}

fn dpapi_unprotect(cipher: &[u8]) -> Result<Vec<u8>, String> {
    let input = blob_from_bytes(cipher);
    let mut output = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: ptr::null_mut(),
    };
    let ok = unsafe {
        CryptUnprotectData(
            &input,
            ptr::null_mut(),
            ptr::null(),
            ptr::null(),
            ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut output,
        )
    };
    if ok == 0 {
        return Err(format!(
            "Windows DPAPI could not decrypt a saved secret (error {}). The data was likely created by a different Windows user.",
            std::io::Error::last_os_error().raw_os_error().unwrap_or(0)
        ));
    }
    Ok(take_blob(output))
}

pub fn protect_b64(plain: &str) -> Result<String, String> {
    let encrypted = dpapi_protect(plain.as_bytes())?;
    if encrypted.is_empty() {
        return Err("Windows DPAPI returned an empty secret.".to_string());
    }
    Ok(STANDARD.encode(encrypted))
}

pub fn unprotect_b64(encoded: &str) -> Result<String, String> {
    let cipher = STANDARD
        .decode(encoded)
        .map_err(|_| "A saved secret is corrupted and could not be decoded.".to_string())?;
    let plain = dpapi_unprotect(&cipher)?;
    String::from_utf8(plain).map_err(|_| "A saved secret could not be read as text.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip() {
        let secret = "refresh-token-example-123";
        let sealed = protect_b64(secret).unwrap();
        assert_ne!(sealed, secret);
        assert_eq!(unprotect_b64(&sealed).unwrap(), secret);
    }
}
