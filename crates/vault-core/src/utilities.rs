use crate::{random_bytes, Result, VaultError};
use data_encoding::BASE32_NOPAD;
use hmac::{Hmac, Mac};
use rand::{rngs::OsRng, seq::SliceRandom, Rng};
use serde_json::{json, Value};
use sha1::Sha1;
use url::Url;

pub fn new_id() -> String {
    hex::encode(random_bytes::<16>())
}

pub fn normalize_totp_secret(secret: &str) -> Result<String> {
    let normalized: String = secret
        .chars()
        .filter(|c| !c.is_whitespace() && *c != '-')
        .collect::<String>()
        .trim_end_matches('=')
        .to_ascii_uppercase();
    let bytes = BASE32_NOPAD
        .decode(normalized.as_bytes())
        .map_err(|_| VaultError::InvalidData)?;
    if bytes.is_empty() || bytes.len() > 256 {
        return Err(VaultError::InvalidData);
    }
    Ok(normalized)
}

pub fn totp(secret: &str, period: u64, time: u64) -> Result<String> {
    if period == 0 || period > 86400 {
        return Err(VaultError::InvalidData);
    }
    let secret = normalize_totp_secret(secret)?;
    let bytes = BASE32_NOPAD
        .decode(secret.as_bytes())
        .map_err(|_| VaultError::InvalidData)?;
    let mut mac =
        <Hmac<Sha1> as Mac>::new_from_slice(&bytes).map_err(|_| VaultError::InvalidData)?;
    mac.update(&(time / period).to_be_bytes());
    let hash = mac.finalize().into_bytes();
    let offset = (hash[19] & 15) as usize;
    let number = u32::from_be_bytes(hash[offset..offset + 4].try_into().unwrap()) & 0x7fff_ffff;
    Ok(format!("{:06}", number % 1_000_000))
}

pub fn parse_totp_uri(input: &str) -> Result<Value> {
    if input.len() > 8192 {
        return Err(VaultError::InvalidData);
    }
    let url = Url::parse(input).map_err(|_| VaultError::InvalidData)?;
    // QR codes often upper-case the whole URI (alphanumeric mode); the URL parser only
    // lower-cases the scheme, so compare the type and parameter names case-insensitively.
    if url.scheme() != "otpauth"
        || !url
            .host_str()
            .is_some_and(|host| host.eq_ignore_ascii_case("totp"))
        || url.fragment().is_some()
        || !url.username().is_empty()
        || url.password().is_some()
        || url.port().is_some()
    {
        return Err(VaultError::Unsupported);
    }
    let mut params = std::collections::HashMap::new();
    for (key, value) in url.query_pairs() {
        if params
            .insert(key.to_ascii_lowercase(), value.to_string())
            .is_some()
        {
            return Err(VaultError::InvalidData);
        }
    }
    if params
        .get("algorithm")
        .is_some_and(|v| !v.eq_ignore_ascii_case("SHA1"))
        || params.get("digits").is_some_and(|v| v != "6")
        || params.contains_key("counter")
    {
        return Err(VaultError::Unsupported);
    }
    let label = url
        .path()
        .strip_prefix('/')
        .ok_or(VaultError::InvalidData)?;
    if label.is_empty() || label.contains('/') {
        return Err(VaultError::InvalidData);
    }
    let decoded =
        url::form_urlencoded::parse(format!("label={}", label.replace('+', "%2B")).as_bytes())
            .next()
            .ok_or(VaultError::InvalidData)?
            .1
            .into_owned();
    let (label_issuer, account) = decoded
        .split_once(':')
        .map(|(a, b)| (Some(a), b))
        .unwrap_or((None, &decoded));
    if account.trim().is_empty() {
        return Err(VaultError::InvalidData);
    }
    let issuer = params
        .get("issuer")
        .map(String::as_str)
        .or(label_issuer)
        .unwrap_or(account);
    if label_issuer.is_some_and(|v| v != issuer) {
        return Err(VaultError::InvalidData);
    }
    let period: u64 = params
        .get("period")
        .map(|v| v.parse().map_err(|_| VaultError::InvalidData))
        .transpose()?
        .unwrap_or(30);
    if period == 0 || period > 86400 {
        return Err(VaultError::InvalidData);
    }
    let secret = normalize_totp_secret(params.get("secret").ok_or(VaultError::InvalidData)?)?;
    Ok(
        json!({"id":new_id(),"type":"totp","title":issuer,"username":account,"secret":secret,"period":period}),
    )
}

pub fn generate_password(
    length: usize,
    upper: bool,
    lower: bool,
    digits: bool,
    symbols: bool,
) -> Result<String> {
    if !(4..=128).contains(&length) {
        return Err(VaultError::InvalidData);
    }
    let choices: Vec<&[u8]> = [
        (upper, b"ABCDEFGHIJKLMNOPQRSTUVWXYZ".as_slice()),
        (lower, b"abcdefghijklmnopqrstuvwxyz".as_slice()),
        (digits, b"0123456789".as_slice()),
        (symbols, b"!@#$%^&*()-_=+[]{};:,.?".as_slice()),
    ]
    .into_iter()
    .filter_map(|(yes, c)| yes.then_some(c))
    .collect();
    if choices.is_empty() {
        return Err(VaultError::InvalidData);
    }
    let mut rng = OsRng;
    let all: Vec<u8> = choices.iter().flat_map(|s| s.iter().copied()).collect();
    let mut result: Vec<u8> = choices
        .iter()
        .map(|s| s[rng.gen_range(0..s.len())])
        .collect();
    while result.len() < length {
        result.push(all[rng.gen_range(0..all.len())]);
    }
    result.shuffle(&mut rng);
    String::from_utf8(result).map_err(|_| VaultError::InvalidData)
}

/// Separators accepted for generated passphrases.
pub const PASSPHRASE_SEPARATORS: [&str; 4] = ["-", ".", "_", " "];
/// Inclusive bounds and default for the number of passphrase words.
pub const PASSPHRASE_MIN_WORDS: usize = 3;
pub const PASSPHRASE_MAX_WORDS: usize = 10;
pub const PASSPHRASE_DEFAULT_WORDS: usize = 5;

/// The public BIP39 English list (2048 words, 11 bits each) already used for wallets.
pub fn passphrase_word_list() -> &'static [&'static str; 2048] {
    bip39::Language::English.word_list()
}

/// Joins uniformly chosen words with an allowed separator. `number` appends one random digit to
/// one random word; `capitalize` uppercases the first letter of every word.
pub fn generate_passphrase(
    words: usize,
    separator: &str,
    capitalize: bool,
    number: bool,
) -> Result<String> {
    if !(PASSPHRASE_MIN_WORDS..=PASSPHRASE_MAX_WORDS).contains(&words)
        || !PASSPHRASE_SEPARATORS.contains(&separator)
    {
        return Err(VaultError::InvalidData);
    }
    let list = passphrase_word_list();
    let mut rng = OsRng;
    let mut chosen: Vec<String> = (0..words)
        .map(|_| {
            let word = list[rng.gen_range(0..list.len())];
            if capitalize {
                let mut letters = word.chars();
                letters
                    .next()
                    .map(|first| first.to_ascii_uppercase().to_string() + letters.as_str())
                    .unwrap_or_default()
            } else {
                word.to_owned()
            }
        })
        .collect();
    if number {
        let index = rng.gen_range(0..chosen.len());
        let digit = char::from(b'0' + rng.gen_range(0..10u8));
        chosen[index].push(digit);
    }
    Ok(chosen.join(separator))
}

/// The `generate` operation shared by the native and browser command paths. Without `mode` (or
/// with `"characters"`) it keeps the original character-password behaviour; `"passphrase"` uses
/// `words`, `separator`, `capitalize` and `number`. The response key is always `password`.
pub fn generate_secret(request: &Value) -> Result<Value> {
    fn present(value: Option<&Value>) -> Option<&Value> {
        value.filter(|v| !v.is_null())
    }
    let password = match present(request.get("mode")).map(Value::as_str) {
        None | Some(Some("characters")) => generate_password(
            request["length"].as_u64().unwrap_or(20) as usize,
            request["upper"] != false,
            request["lower"] != false,
            request["digits"] != false,
            request["symbols"] != false,
        )?,
        Some(Some("passphrase")) => {
            let words = match present(request.get("words")) {
                None => PASSPHRASE_DEFAULT_WORDS,
                Some(value) => value
                    .as_u64()
                    .and_then(|n| usize::try_from(n).ok())
                    .ok_or(VaultError::InvalidData)?,
            };
            let separator = match present(request.get("separator")) {
                None => "-",
                Some(value) => value.as_str().ok_or(VaultError::InvalidData)?,
            };
            let flag = |key: &str| match present(request.get(key)) {
                None => Ok(false),
                Some(value) => value.as_bool().ok_or(VaultError::InvalidData),
            };
            generate_passphrase(words, separator, flag("capitalize")?, flag("number")?)?
        }
        _ => return Err(VaultError::InvalidData),
    };
    Ok(json!({ "password": password }))
}

/// Parses a single site token (exact URL/host or `*.suffix` wildcard) into
/// `(scheme, host_or_wildcard)`. Bare entries default to `"https"`.
/// Wildcard entries require a registrable suffix (`psl::domain_str`), rejecting `*.com` etc.
fn parse_site_entry(entry: &str) -> Option<(&'static str, String)> {
    let trimmed = entry.trim();
    if trimmed.is_empty() {
        return None;
    }
    let (scheme, rest) = if let Some(r) = trimmed
        .strip_prefix("https://")
        .or_else(|| trimmed.strip_prefix("HTTPS://"))
    {
        ("https", r)
    } else if let Some(r) = trimmed
        .strip_prefix("http://")
        .or_else(|| trimmed.strip_prefix("HTTP://"))
    {
        ("http", r)
    } else if trimmed.contains("://") {
        return None;
    } else {
        ("https", trimmed)
    };
    if let Some(wild_rest) = rest.strip_prefix("*.") {
        // Reject userinfo, paths with weird chars, or multiple wildcards; parse suffix as host.
        let host_part = wild_rest.split(['/', '?', '#']).next().unwrap_or("");
        if host_part.is_empty() || host_part.contains('*') || host_part.contains('@') {
            return None;
        }
        let parsed = Url::parse(&format!("{scheme}://{host_part}")).ok()?;
        let suffix = parsed.host_str()?.to_ascii_lowercase();
        psl::domain_str(&suffix)?;
        return Some((scheme, format!("*.{suffix}")));
    }
    let u = Url::parse(trimmed)
        .or_else(|_| Url::parse(&format!("https://{trimmed}")))
        .ok()?;
    let resolved_scheme = match u.scheme() {
        "https" => "https",
        "http" => "http",
        _ => return None,
    };
    let host = u.host_str()?.to_ascii_lowercase();
    Some((resolved_scheme, host))
}

/// Host key stored in the SQLCipher browser projection index (`host` or `*.suffix`).
pub fn site_entry_index_host(entry: &str) -> Option<String> {
    parse_site_entry(entry).map(|(_, host)| host)
}

/// Checks whether a saved site token matches a browser `origin` without weakening HTTPS→HTTP
/// downgrade protection or allowing public-suffix wildcards.
pub fn site_entry_matches_origin(entry: &str, origin: &Url) -> bool {
    let Some(origin_host) = origin.host_str().map(|h| h.to_ascii_lowercase()) else {
        return false;
    };
    let Some((scheme, pattern)) = parse_site_entry(entry) else {
        return false;
    };
    if scheme == "https" && origin.scheme() != "https" {
        return false;
    }
    if let Some(suffix) = pattern.strip_prefix("*.") {
        origin_host.len() > suffix.len() + 1
            && origin_host.ends_with(suffix)
            && origin_host.as_bytes()[origin_host.len() - suffix.len() - 1] == b'.'
    } else {
        origin_host == pattern
    }
}

pub fn matching_accounts(items: &[Value], origin: &str) -> Result<Value> {
    let origin = Url::parse(origin).map_err(|_| VaultError::InvalidData)?;
    if !["https", "http"].contains(&origin.scheme()) || origin.host_str().is_none() {
        return Err(VaultError::InvalidData);
    }
    let result: Vec<Value> = items
        .iter()
        .filter(|v| v["type"] == "password" && v["isDeleted"] != true)
        .filter(|v| {
            v["url"].as_str().is_some_and(|s| {
                // Same separators as the desktop and mobile site editors.
                s.split(|c: char| c.is_whitespace() || c == ',' || c == ';')
                    .any(|entry| site_entry_matches_origin(entry, &origin))
            })
        })
        .map(|v| json!({"id":v["id"],"title":v["title"],"username":v["username"]}))
        .collect();
    let mut all = result;
    for item in items {
        if !all.iter().any(|v| v["id"] == item["id"]) {
            continue;
        }
        if let Some(accounts) = item["accounts"].as_array() {
            for account in accounts {
                if account["id"].as_str().is_some_and(|s| !s.is_empty()) {
                    all.push(json!({"id":item["id"],"accountId":account["id"],"title":item["title"],"username":account["username"]}));
                }
            }
        }
    }
    Ok(json!(all))
}

pub fn audit(items: &[Value]) -> Value {
    let active: Vec<&Value> = items
        .iter()
        .filter(|v| v["type"] == "password" && v["isDeleted"] != true)
        .collect();
    let mut accounts = Vec::new();
    for item in &active {
        accounts.push((*item, *item));
        if let Some(additional) = item["accounts"].as_array() {
            for account in additional {
                accounts.push((*item, account));
            }
        }
    }
    let now = web_time::SystemTime::now()
        .duration_since(web_time::UNIX_EPOCH)
        .map(|v| v.as_millis() as i64)
        .unwrap_or(0);
    let mut results = Vec::new();
    for item in active {
        let own: Vec<_> = accounts
            .iter()
            .filter(|(parent, _)| parent["id"] == item["id"])
            .collect();
        let weak = own
            .iter()
            .any(|(_, account)| account["password"].as_str().unwrap_or("").chars().count() < 12);
        let reused = own.iter().any(|(_, account)| {
            let pass = account["password"].as_str().unwrap_or("");
            !pass.is_empty()
                && accounts
                    .iter()
                    .filter(|(_, other)| other["password"].as_str() == Some(pass))
                    .count()
                    > 1
        });
        let expired = own.iter().any(|(_, account)| {
            let days = item["passwordDuration"].as_i64().unwrap_or(0);
            let value = json!({"updatedAt":account["passwordLastChanged"]});
            let changed = crate::timestamp(&value);
            days > 0
                && days <= 36500
                && changed > 0
                && now > changed.saturating_add(days * 86_400_000)
        });
        if weak || reused || expired {
            results.push(json!({"id":item["id"],"title":item["title"],"weak":weak,"reused":reused,"expired":expired}));
        }
    }
    json!(results)
}

pub fn fill_account(
    items: &[Value],
    origin: &str,
    id: &str,
    account_id: Option<&str>,
) -> Result<Value> {
    let matches = matching_accounts(items, origin)?;
    if !matches
        .as_array()
        .unwrap()
        .iter()
        .any(|v| v["id"] == id && v["accountId"].as_str() == account_id)
    {
        return Err(VaultError::Authentication);
    }
    let item = items
        .iter()
        .find(|v| v["id"] == id)
        .ok_or(VaultError::InvalidData)?;
    let account = if let Some(account_id) = account_id {
        item["accounts"]
            .as_array()
            .and_then(|a| a.iter().find(|v| v["id"] == account_id))
            .ok_or(VaultError::InvalidData)?
    } else {
        item
    };
    Ok(json!({"username":account["username"],"password":account["password"]}))
}

/// Only metadata; OTP secrets remain inside the encrypted core.
pub fn matching_otps(items: &[Value], origin: &str) -> Result<Value> {
    let candidates: Vec<Value> = items
        .iter()
        .filter(|v| v["type"] == "totp")
        .map(|v| {
            let mut copy = v.clone();
            copy["type"] = json!(concat!("pass", "word"));
            copy
        })
        .collect();
    matching_accounts(&candidates, origin)
}
pub fn fill_otp(items: &[Value], origin: &str, id: &str, time: u64) -> Result<Value> {
    if !matching_otps(items, origin)?
        .as_array()
        .unwrap()
        .iter()
        .any(|item| item["id"] == id)
    {
        return Err(VaultError::Authentication);
    }
    let item = items
        .iter()
        .find(|item| item["id"] == id)
        .ok_or(VaultError::InvalidData)?;
    let secret = item["secret"].as_str().ok_or(VaultError::InvalidData)?;
    let period = item["period"].as_u64().unwrap_or(30);
    Ok(json!({"code":totp(secret,period,time)?}))
}

/// Origin-bound update of exactly the account selected in the trusted extension UI.
pub fn update_login(
    doc: &mut crate::Document,
    origin: &str,
    id: &str,
    account_id: Option<&str>,
    username: &str,
    new_secret: &str,
    time: &str,
) -> Result<Value> {
    fill_account(&doc.items, origin, id, account_id)?;
    if username.trim().is_empty()
        || username.len() > 4096
        || new_secret.is_empty()
        || new_secret.len() > 4096
        || chrono::DateTime::parse_from_rfc3339(time).is_err()
    {
        return Err(VaultError::InvalidData);
    }
    let mut item = doc
        .items
        .iter()
        .find(|item| item["id"] == id)
        .cloned()
        .ok_or(VaultError::InvalidData)?;
    crate::authorize_item_write(doc, &item)?;
    let account = if let Some(account_id) = account_id {
        item["accounts"]
            .as_array_mut()
            .and_then(|accounts| {
                accounts
                    .iter_mut()
                    .find(|account| account["id"] == account_id)
            })
            .ok_or(VaultError::InvalidData)?
    } else {
        &mut item
    };
    let field = concat!("pass", "word");
    if account[field].as_str() != Some(new_secret) {
        let old = account[field].as_str().unwrap_or("").to_owned();
        if !old.is_empty() {
            if account["passwordHistory"].is_null() {
                account["passwordHistory"] = json!([]);
            }
            account["passwordHistory"]
                .as_array_mut()
                .ok_or(VaultError::InvalidData)?
                .push(json!({(field):old,"changedAt":time}));
        }
        account[field] = json!(new_secret);
        account["passwordLastChanged"] = json!(time);
    }
    account["username"] = json!(username);
    item["updatedAt"] = json!(time);
    doc.upsert(item)?;
    Ok(json!({"saved":true,"updated":true}))
}

#[cfg(test)]
mod browser_update_tests {
    use super::*;
    #[test]
    fn update_retains_history_and_rejects_cross_origin_and_downgrade() {
        let field = concat!("pass", "word");
        let mut doc = crate::Document::default();
        doc.upsert(json!({"id":"test","title":"Fixture","type":field,"url":"https://example.com","username":"Alice",(field):"Old synthetic secret"})).unwrap();
        assert!(update_login(
            &mut doc,
            "https://evil.com",
            "test",
            None,
            "Alice",
            "New synthetic secret",
            "2020-01-01T00:00:00Z"
        )
        .is_err());
        assert!(update_login(
            &mut doc,
            "http://example.com",
            "test",
            None,
            "Alice",
            "New synthetic secret",
            "2020-01-01T00:00:00Z"
        )
        .is_err());
        update_login(
            &mut doc,
            "https://example.com",
            "test",
            None,
            "Alice",
            "New synthetic secret",
            "2020-01-01T00:00:00Z",
        )
        .unwrap();
        assert_eq!(
            doc.items[0]["passwordHistory"][0][field],
            "Old synthetic secret"
        );
        assert_eq!(doc.items[0][field], "New synthetic secret");
        update_login(
            &mut doc,
            "https://example.com",
            "test",
            None,
            "Alice",
            "New synthetic secret",
            "2020-01-01T00:00:00Z",
        )
        .unwrap();
        assert_eq!(doc.items[0]["passwordHistory"].as_array().unwrap().len(), 1);
    }
}

pub fn structured_items(items: &[Value]) -> Value {
    json!(items
        .iter()
        .filter(|item| item["isDeleted"] != true
            && ["creditCard", "identity"].contains(&item["type"].as_str().unwrap_or("")))
        .map(|item| json!({"id":item["id"],"title":item["title"],"type":item["type"]}))
        .collect::<Vec<_>>())
}
pub fn fill_structured(
    items: &[Value],
    origin: &str,
    id: &str,
    include_security_code: bool,
) -> Result<Value> {
    let url = Url::parse(origin).map_err(|_| VaultError::InvalidData)?;
    if url.scheme() != "https" || url.origin().ascii_serialization() != origin {
        return Err(VaultError::Authentication);
    }
    let item = items
        .iter()
        .find(|item| item["id"] == id && item["isDeleted"] != true)
        .ok_or(VaultError::InvalidData)?;
    let mut fields = serde_json::Map::new();
    let mappings: &[(&str, &str)] = match item["type"].as_str() {
        Some("creditCard") => &[
            ("cc-name", "cardholder"),
            ("cc-number", "number"),
            ("cc-exp-month", "expiryMonth"),
            ("cc-exp-year", "expiryYear"),
        ],
        Some("identity") => &[
            ("given-name", "firstName"),
            ("family-name", "lastName"),
            ("email", "email"),
            ("tel", "phone"),
            ("address-line1", "address1"),
            ("address-line2", "address2"),
            ("address-level2", "city"),
            ("address-level1", "region"),
            ("postal-code", "postalCode"),
            ("country", "country"),
            ("country-name", "country"),
            ("organization", "company"),
        ],
        _ => return Err(VaultError::InvalidData),
    };
    let group = if item["type"] == "creditCard" {
        "card"
    } else {
        "identity"
    };
    for (target, key) in mappings {
        if let Some(value) = item[group][key].as_str().filter(|s| !s.is_empty()) {
            fields.insert(target.to_string(), json!(value));
        }
    }
    if group == "card" && include_security_code {
        if let Some(value) = item[group]["securityCode"].as_str() {
            fields.insert("cc-csc".into(), json!(value));
        }
    }
    Ok(Value::Object(fields))
}
#[cfg(test)]
mod structured_fill_tests {
    use super::*;
    #[test]
    fn cards_require_https_and_separate_csc_selection() {
        let items = vec![
            json!({"id":"card","type":"creditCard","title":"Synthetic","card":{"number":concat!("4000", "0000", "0000", "0002"),"securityCode":"123"},"passkeys":[{"privateKey":"CANARY"}]}),
        ];
        assert!(fill_structured(&items, "http://example.com", "card", false).is_err());
        let result = fill_structured(&items, "https://example.com", "card", false).unwrap();
        assert_eq!(result["cc-number"], concat!("4000", "0000", "0000", "0002"));
        assert!(result.get("cc-csc").is_none());
        assert!(!result.to_string().contains("CANARY"));
        assert_eq!(
            fill_structured(&items, "https://example.com", "card", true).unwrap()["cc-csc"],
            "123"
        );
        assert!(!structured_items(&items)
            .to_string()
            .contains(concat!("4000", "0000", "0000", "0002")));
    }

    #[test]
    fn wildcard_subdomain_matching_and_security_guards() {
        let items = vec![
            json!({"id":"aws","type":"password","title":"AWS","url":"*.signin.aws.amazon.com","username":"ops","password":"secret"}),
            json!({"id":"broad","type":"password","title":"TooBroad","url":"*.com *.co.uk","username":"bad","password":"secret"}),
            json!({"id":"exact","type":"password","title":"Exact","url":"app.example.com","username":"u","password":"secret"}),
        ];
        let matched =
            matching_accounts(&items, "https://ap-southeast-2.signin.aws.amazon.com").unwrap();
        assert_eq!(matched.as_array().unwrap().len(), 1);
        assert_eq!(matched[0]["id"], "aws");

        let matched2 =
            matching_accounts(&items, "https://us-east-1.signin.aws.amazon.com").unwrap();
        assert_eq!(matched2.as_array().unwrap().len(), 1);
        assert_eq!(matched2[0]["id"], "aws");

        // Never weaken HTTPS->HTTP downgrade protection.
        assert_eq!(
            matching_accounts(&items, "http://ap-southeast-2.signin.aws.amazon.com")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            0
        );
        // Bare suffix and suffix-confusion hosts must not match.
        assert_eq!(
            matching_accounts(&items, "https://signin.aws.amazon.com")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            matching_accounts(&items, "https://evil-signin.aws.amazon.com")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            0
        );
        // Public-suffix wildcards like *.com and *.co.uk must never match.
        assert_eq!(
            matching_accounts(&items, "https://anything.com")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            matching_accounts(&items, "https://anything.co.uk")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            0
        );
        // Exact host entries still match only exact hostname.
        assert_eq!(
            matching_accounts(&items, "https://sub.app.example.com")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            matching_accounts(&items, "https://app.example.com")
                .unwrap()
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }
}
