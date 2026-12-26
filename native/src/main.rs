//! A single-use signer for DSHM's managed ARM64 process.
//! Only anonymous test identities can be generated. Export accepts a user-provided
//! identity in a single-use encrypted envelope. No network, account, shell or installation functions.
use aes_gcm::{
    aead::{Aead, Payload},
    Aes256Gcm, KeyInit, Nonce,
};
use base64::{engine::general_purpose::STANDARD as B64, Engine};
use der::{pem::LineEnding, DecodePem, Encode, EncodePem};
use hapsigner::{
    ApplicationVerifier, HapSigner, InputFormat, ProfileSigner, ProfileVerifier, SignOptions,
    SigningAlgorithm, SigningKey, SigningMaterial,
};
use p256::{ecdh::diffie_hellman, elliptic_curve::sec1::ToEncodedPoint, PublicKey, SecretKey};
use p256::{
    ecdsa::{DerSignature, SigningKey as Ec},
    pkcs8::EncodePrivateKey,
};
use rand::{rngs::OsRng, Rng};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{Read, Write},
    path::Path,
    str::FromStr,
    time::{Duration, SystemTime, UNIX_EPOCH},
};
use x509_cert::{
    builder::{Builder, CertificateBuilder, Profile},
    name::Name,
    serial_number::SerialNumber,
    spki::SubjectPublicKeyInfoOwned,
    time::Validity,
    Certificate,
};
use zeroize::Zeroizing;

type Checked<T> = Result<T, &'static str>;
const ALGO: SigningAlgorithm = SigningAlgorithm::EcdsaSha256;
const LIMIT: u64 = 512 * 1024 * 1024;

fn now() -> Checked<u64> {
    Ok(SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(|_| "binding")?
        .as_secs())
}
fn hash(b: &[u8]) -> String {
    format!("{:x}", Sha256::digest(b))
}
fn field<'a>(o: &'a Value, k: &str) -> Checked<&'a str> {
    o[k].as_str().ok_or("input")
}
fn bytes(o: &Value, k: &str) -> Checked<Vec<u8>> {
    B64.decode(field(o, k)?).map_err(|_| "key")
}

fn certificate(
    subject: &str,
    key: &Ec,
    issuer: &Ec,
    profile: Profile,
) -> Result<Certificate, Box<dyn std::error::Error>> {
    let name = Name::from_str(subject)?;
    let public = SubjectPublicKeyInfoOwned::from_key(*key.verifying_key())?;
    let serial = SerialNumber::from(OsRng.gen::<u64>() | 1);
    let validity = Validity::from_now(Duration::from_secs(3600))?;
    Ok(
        CertificateBuilder::new(profile, serial, validity, name, public, issuer)?
            .build::<DerSignature>()?,
    )
}

// 一次运行只生成一张应用调试证书，测试根和 Profile 签发密钥均不会落盘。
struct Trial {
    app: SigningKey,
    pem: String,
    issuer: ProfileSigner,
}
impl Trial {
    fn new() -> Result<Self, Box<dyn std::error::Error>> {
        let root_key = Ec::random(&mut OsRng);
        let root = certificate("CN=HAP Lab Test Root", &root_key, &root_key, Profile::Root)?;
        let sub_key = Ec::random(&mut OsRng);
        let sub = certificate(
            "CN=HAP Lab Test CA",
            &sub_key,
            &root_key,
            Profile::SubCA {
                issuer: root.tbs_certificate.subject.clone(),
                path_len_constraint: Some(0),
            },
        )?;
        let leaf = |label: &str| -> Result<(SigningKey, String), Box<dyn std::error::Error>> {
            let key = Ec::random(&mut OsRng);
            let cert = certificate(
                label,
                &key,
                &sub_key,
                Profile::Leaf {
                    issuer: sub.tbs_certificate.subject.clone(),
                    enable_key_agreement: false,
                    enable_key_encipherment: false,
                },
            )?;
            Ok((
                SigningKey {
                    private_key_der: key.to_pkcs8_der()?.as_bytes().to_vec(),
                    cert_chain: vec![cert.to_der()?, sub.to_der()?, root.to_der()?],
                },
                cert.to_pem(LineEnding::LF)?,
            ))
        };
        let (app, pem) = leaf("CN=HAP Lab Offline App")?;
        let (profile, _) = leaf("CN=HAP Lab Offline Profile")?;
        Ok(Self {
            app,
            pem,
            issuer: ProfileSigner::new(profile, ALGO),
        })
    }
    fn credentials(&self, job: &Value) -> Checked<SigningMaterial> {
        let time = now()?;
        let text = json!({"version-name":"2.0.0","version-code":2,"uuid":format!("{:032x}",OsRng.gen::<u128>()),
            "type":"debug","validity":{"not-before":time-30,"not-after":time+1800},
            "bundle-info":{"developer-id":"OFFLINE-TEST","development-certificate":self.pem,
                "bundle-name":job["bundle"],"apl":"normal","app-feature":"hos_normal_app"},
            "acls":{"allowed-acls":job["acl"]},"permissions":{"restricted-permissions":[]},
            "debug-info":{"device-ids":["0".repeat(64)],"device-id-type":"udid"},"issuer":"Offline test only"});
        let signed = self
            .issuer
            .sign(text.to_string().as_bytes())
            .map_err(|_| "profile")?;
        SigningMaterial::from_der(
            self.app.private_key_der.clone(),
            self.app.cert_chain.clone(),
            signed,
            ALGO,
        )
        .map_err(|_| "key")
    }
}

fn supplied(value: &Value) -> Checked<SigningMaterial> {
    let chain = SigningKey::cert_chain_from_bytes(&bytes(value, "chain")?).map_err(|_| "key")?;
    let profile = bytes(value, "profile")?;
    let secret = if value.get("pkcs8").is_some() {
        bytes(value, "pkcs8")?
    } else {
        let store = Zeroizing::new(bytes(value, "p12")?);
        let mut key = SigningKey::from_pkcs12(
            &store,
            field(value, "password")?,
            field(value, "alias")?,
            field(value, "keyPassword")?,
        )
        .map_err(|_| "key")?;
        std::mem::take(&mut key.private_key_der)
    };
    SigningMaterial::from_der(secret, chain, profile, ALGO).map_err(|_| "key")
}

fn binding(material: &SigningMaterial, job: &Value) -> Checked<()> {
    let signed = ProfileVerifier::verify(material.signed_profile()).map_err(|_| "profile")?;
    let p: Value = serde_json::from_slice(&signed.content).map_err(|_| "profile")?;
    let bundle = &p["bundle-info"];
    let time = now()?;
    let acl = job["acl"].as_array().ok_or("input")?;
    let allowed = p["acls"]["allowed-acls"].as_array();
    if p["type"] != "debug"
        || bundle["bundle-name"] != job["bundle"]
        || p["validity"]["not-before"].as_u64().ok_or("binding")? > time
        || p["validity"]["not-after"].as_u64().ok_or("binding")? <= time
        || !p["debug-info"]["device-ids"]
            .as_array()
            .is_some_and(|v| !v.is_empty())
        || acl.iter().any(|a| !allowed.is_some_and(|v| v.contains(a)))
    {
        return Err("binding");
    }
    let leaf =
        Certificate::from_pem(field(bundle, "development-certificate")?).map_err(|_| "binding")?;
    if material.certificate_chain().first() != Some(&leaf.to_der().map_err(|_| "binding")?) {
        return Err("binding");
    }
    Ok(())
}

// 共享目录中的未签名包先复制到进程独占的目录。摘要与用户确认的清单逐项核对。
fn checked_copy(input: &Path, dest: &Path, expected: &str) -> Checked<()> {
    let info = fs::symlink_metadata(input).map_err(|_| "input")?;
    if !info.is_file() || info.len() > LIMIT {
        return Err("input");
    }
    let mut source = fs::File::open(input).map_err(|_| "input")?.take(LIMIT + 1);
    let mut file = fs::File::create_new(dest).map_err(|_| "input")?;
    let mut block = vec![0; 256 * 1024];
    let mut digest = Sha256::new();
    let mut count = 0;
    loop {
        let n = source.read(&mut block).map_err(|_| "input")?;
        if n == 0 {
            break;
        }
        count += n as u64;
        digest.update(&block[..n]);
        file.write_all(&block[..n]).map_err(|_| "input")?;
    }
    if count != info.len() || format!("{:x}", digest.finalize()) != expected {
        return Err("input");
    }
    Ok(())
}

fn one(
    folder: &Path,
    i: usize,
    job: &Value,
    material: SigningMaterial,
    export: bool,
) -> Checked<()> {
    binding(&material, job)?;
    let cert = material.certificate_chain()[0].clone();
    let profile = material.signed_profile().to_vec();
    let src = Path::new("source.hap");
    let dest = Path::new("signed.hap");
    checked_copy(
        &folder.join(format!("input-{i}.hap")),
        src,
        field(job, "sha256")?,
    )?;
    HapSigner::new(material, SignOptions::default())
        .sign_file(src, Path::new("./signed.hap"))
        .map_err(|_| "sign")?;
    fs::remove_file(src).map_err(|_| "cleanup")?;
    let mut result = fs::read(dest).map_err(|_| "verify")?;
    let check = ApplicationVerifier::new(&result)
        .verify(InputFormat::Zip)
        .map_err(|_| "verify")?;
    if !check.certificates.contains(&cert)
        || check.profile.as_ref() != Some(&profile)
        || check.signing_block_version != Some(3)
        || check.properties.is_empty()
    {
        return Err("binding");
    }
    let digest = hash(&result);
    if export {
        let mut out = fs::File::create_new(folder.join("output.hap")).map_err(|_| "output")?;
        out.write_all(&result).map_err(|_| "output")?;
        out.sync_all().map_err(|_| "output")?;
    } else {
        // 仅在测试副本内存中改动一个字节。损坏的副本必须无法通过同一验签器。
        let pos = result.len() / 2;
        result[pos] ^= 1;
        if ApplicationVerifier::new(&result)
            .verify(InputFormat::Zip)
            .is_ok()
        {
            return Err("verify");
        }
    }
    fs::remove_file(dest).map_err(|_| "cleanup")?;
    println!(
        "HAP_OK {i} {} {digest} {} {}",
        result.len(),
        hash(&cert),
        hash(&profile)
    );
    Ok(())
}

// DSHM 的 UML 子进程没有标准输入。临时解封密钥只保存在当前受限目录，
// 公钥只从受管进程的标准输出返回。共享目录只有一次性密文和公开包。
fn session() -> Checked<()> {
    let secret = SecretKey::random(&mut OsRng);
    let mut file = fs::File::create_new("session-key").map_err(|_| "transport")?;
    file.write_all(&secret.to_bytes())
        .map_err(|_| "transport")?;
    println!(
        "HAP_SESSION {}",
        B64.encode(secret.public_key().to_encoded_point(false).as_bytes())
    );
    Ok(())
}
fn unseal(folder: &Path, input: &str) -> Checked<Zeroizing<Vec<u8>>> {
    let raw = Zeroizing::new(fs::read("session-key").map_err(|_| "transport")?);
    fs::remove_file("session-key").map_err(|_| "transport")?;
    let secret = SecretKey::from_slice(&raw).map_err(|_| "transport")?;
    let mut data = Vec::new();
    let path = folder.join("wrapped.json");
    if !fs::symlink_metadata(&path)
        .map_err(|_| "transport")?
        .is_file()
    {
        return Err("transport");
    }
    fs::File::open(&path)
        .map_err(|_| "transport")?
        .take(4200001)
        .read_to_end(&mut data)
        .map_err(|_| "transport")?;
    if data.len() > 4200000 {
        return Err("transport");
    }
    let envelope: Value = serde_json::from_slice(&data).map_err(|_| "transport")?;
    let peer = PublicKey::from_sec1_bytes(&bytes(&envelope, "key")?).map_err(|_| "transport")?;
    let shared = diffie_hellman(secret.to_nonzero_scalar(), peer.as_affine());
    let mut key = Zeroizing::new([0u8; 32]);
    let kdf = hkdf::Hkdf::<Sha256>::new(Some(input.as_bytes()), shared.raw_secret_bytes());
    kdf.expand(b"hap-lab-v1", &mut *key)
        .map_err(|_| "transport")?;
    let cipher = Aes256Gcm::new_from_slice(&*key).map_err(|_| "transport")?;
    let iv = bytes(&envelope, "iv")?;
    if iv.len() != 12 {
        return Err("transport");
    }
    let payload = bytes(&envelope, "data")?;
    cipher
        .decrypt(
            Nonce::from_slice(&iv),
            Payload {
                msg: &payload,
                aad: input.as_bytes(),
            },
        )
        .map(Zeroizing::new)
        .map_err(|_| "transport")
}

// 仅宿主测试构建启用。只为当前进程新生成一次性、未获设备信任的测试材料。
#[cfg(feature = "host-fixtures")]
fn fixture(job: &Value) -> Checked<()> {
    let trial = Trial::new().map_err(|_| "key")?;
    let m = trial.credentials(job)?;
    let chain = m
        .certificate_chain()
        .iter()
        .flat_map(|c| c.iter().copied())
        .collect::<Vec<_>>();
    println!(
        "{}",
        json!({"pkcs8":B64.encode(&trial.app.private_key_der),"profile":B64.encode(m.signed_profile()),"chain":B64.encode(chain)})
    );
    Ok(())
}

fn run() -> Checked<()> {
    let args = std::env::args().collect::<Vec<_>>();
    if args.len() == 3 && args[1] == "key" {
        return session();
    }
    if args.len() != 3 {
        return Err("input");
    }
    let folder = Path::new(&args[2]);
    let plan = fs::read("plan.json").map_err(|_| "input")?;
    if plan.len() > 131072 {
        return Err("input");
    }
    let jobs: Vec<Value> = serde_json::from_slice(&plan).map_err(|_| "input")?;
    if jobs.is_empty() || jobs.len() > 4 {
        return Err("input");
    }
    #[cfg(feature = "host-fixtures")]
    if args[1] == "fixture" {
        return fixture(&jobs[0]);
    }
    if !["check", "export"].contains(&args[1].as_str()) {
        return Err("input");
    }
    if args[1] == "check" {
        let trial = Trial::new().map_err(|_| "key")?;
        for (i, job) in jobs.iter().enumerate() {
            one(folder, i, job, trial.credentials(job)?, false)?
        }
    } else {
        if jobs.len() != 1 {
            return Err("input");
        }
        let data = unseal(folder, field(&jobs[0], "sha256")?)?;
        let value: Value = serde_json::from_slice(&data).map_err(|_| "transport")?;
        let identity = supplied(&value)?;
        drop(value);
        drop(data);
        one(folder, 0, &jobs[0], identity, true)?
    }
    Ok(())
}

fn main() {
    std::panic::set_hook(Box::new(|_| eprintln!("HAP_PANIC")));
    if let Err(reason) = run() {
        println!("HAP_FAIL {reason}");
        std::process::exit(1)
    }
    println!("HAP_CLOSED");
}
