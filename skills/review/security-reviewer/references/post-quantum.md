# Post-Quantum Readiness

**Last verified: 2026-12-03.** Post-quantum guidance changes quickly. Re-check
the sources below before quoting dates, algorithm availability, or protocol
support. If the current date is more than a quarter after this date, treat the
timelines as provisional.

## Why this matters

- **Shor's algorithm** breaks RSA, ECC (ECDSA, EdDSA/Ed25519, ECDH, X25519),
  and finite-field/elliptic-curve Diffie-Hellman. This is the migration driver.
- **Grover's algorithm** gives a quadratic speedup against symmetric ciphers.
  AES-128 drops to roughly 64-bit effective security; AES-256 keeps a healthy
  margin. AES is not broken by Shor.
- **MD5 and SHA-1** are already broken classically. They are a separate,
  usually more urgent, problem. ML-KEM and ML-DSA do not replace them.

NIST IR 8547 (final, October 2026) deprecates quantum-vulnerable public-key
algorithms after 2030 and disallows them under NIST standards after 2035.
For U.S. federal high-impact systems, EO 14412 and OMB M-26-15 set earlier
dates: key establishment by 2030-12-31, digital signatures by 2031-12-31, and
TLS 1.3 by 2030-01-02.

## Threat classification

| Class | Examples | Quantum issue | Urgency |
|---|---|---|---|
| Key establishment | RSA key transport, ECDH, DH, X25519, TLS/SSH KEX, WireGuard | Shor | Highest: harvest-now-decrypt-later |
| Signatures | RSA, ECDSA, EdDSA/Ed25519, certificates, code signing, JWT RS/ES | Shor | Long-lived keys and long validity matter; no HNDL |
| Symmetric | AES-128, 3DES, RC4 | Grover (AES-128); classical (3DES/RC4) | Moderate: move to AES-256-GCM |
| Hashes | MD5, SHA-1 | Classical collision/preimage weaknesses | Fix now, independent of PQC |

## Replacement matrix

| Current | Replace with | Notes |
|---|---|---|
| RSA/ECC/DH key establishment | ML-KEM (FIPS 203), hybrid | TLS 1.3: `X25519MLKEM768`; SSH: `mlkem768x25519-sha256` |
| RSA/ECDSA/EdDSA signatures | ML-DSA (FIPS 204) or SLH-DSA (FIPS 205) | Public TLS PKI is moving to Merkle Tree Certificates, not ML-DSA X.509 |
| AES-128 | AES-256-GCM | Version the ciphertext; do not reuse nonces |
| MD5 / SHA-1 | SHA-256 / SHA-3 | Not a PQC algorithm substitution |
| Fernet | AES-256-GCM | Fernet is AES-128-CBC + HMAC-SHA256 |
| HQC | Future hedge | Selected 2025 as backup KEM; draft expected 2026, final 2027 |

Prefer the highest security level the application can support (ML-KEM-768 or
1024; ML-DSA-65 or 87), hybrid constructions with different mathematical
foundations, and crypto agility.

## Priority rubric

**Critical**

- MD5/SHA-1 used for passwords, authentication, or session tokens.
- Quantum-vulnerable key establishment protecting long-lived confidential data.
- Hardcoded keys, secrets, or private key material in the repository.

**Moderate**

- AES-128 protecting long-lived secrets.
- RSA/ECC signatures with long validity or long-lived keys.
- Protocol-pinned weak crypto with no upgrade path.

**Low**

- SHA-1/MD5 used for non-security digests, cache keys, or checksums.
- Short-lived TLS sessions with hybrid KEX already enabled.
- External dependency the project cannot change.

## Inventory recipes

Exclude `node_modules`, `.git`, `.venv`, `venv`, `dist`, `build`,
`__pycache__`, `site-packages`, `*.lock`, generated code, forks, and archived
repositories unless the user asks for them.

```bash
# Asymmetric and key generation
rg -n -i --glob '!**/{node_modules,.git,.venv,venv,dist,build,__pycache__,site-packages}/**' \
  -e 'rsa|ecdsa|ed25519|curve25519|x25519|diffie|dhparam|genrsa|ssh-keygen|RS256|ES256' .

# Broken hashes
rg -n -i --glob '!**/{node_modules,.git,.venv,venv,dist,build,__pycache__,site-packages}/**' \
  -e 'md5|sha1|sha-1' .

# Symmetric key size
rg -n -i --glob '!**/{node_modules,.git,.venv,venv,dist,build,__pycache__,site-packages}/**' \
  -e 'aes-128|aes128|A128GCM|A128CBC|fernet' .

# Certificates, TLS, SSH
rg -n -i --glob '!**/{node_modules,.git,.venv,venv,dist,build,__pycache__,site-packages}/**' \
  -e 'openssl req|openssl genpkey|ssl_ciphers|ssl_protocols|KexAlgorithms|HostKeyAlgorithms|Ciphers|MACs' .
```

Language-specific starting points:

- **Python**: `hashlib`, `cryptography`, `Crypto`, `jwt`, `passlib`, `bcrypt`,
  `ssl`, `secrets`.
- **JavaScript/TypeScript**: `crypto.createHash`, `createCipheriv`,
  `generateKeyPair`, `crypto.subtle`, `jsonwebtoken`, `jose`, `node-forge`.
- **Go**: `crypto/rsa`, `crypto/ecdsa`, `crypto/elliptic`, `crypto/md5`,
  `crypto/sha1`.
- **Java/C#**: `KeyPairGenerator`, `Cipher.getInstance`,
  `Signature.getInstance`, `RSACryptoServiceProvider`, `MD5CryptoServiceProvider`.
- **Shell/YAML**: `openssl req -newkey rsa`, `ssh-keygen`, `ssl_ciphers`,
  `KexAlgorithms`, `HostKeyAlgorithms`.

## Migration patterns

### Fernet to AES-256-GCM

1. Derive a 32-byte key with the existing KDF (PBKDF2-HMAC-SHA256, HKDF, or
   the current master-key derivation).
2. Store a versioned payload: `v2:` + salt + 96-bit nonce + ciphertext/tag.
3. Decrypt `v2` first; fall back to legacy Fernet; re-encrypt as `v2` on read.
4. Never log the key, nonce, or plaintext. Use a fresh nonce for every write.

### TLS

- Enable the hybrid group `X25519MLKEM768`. It is default in Chrome/Edge 131+,
  Firefox 132+, Safari/iOS 26/macOS 26, and OpenSSL 3.5+.
- Keep RSA/ECDSA certificates for now. Public post-quantum certificates are
  moving to Merkle Tree Certificates (MTC), not ML-DSA X.509.
- ML-DSA X.509 is usable in private PKI (Chrome 150+ supports it for
  user-added roots).

### SSH

- Use `mlkem768x25519-sha256` (OpenSSH 10.0+ default; available since 9.9).
- Enable `WarnWeakCrypto` (client since 10.1, server since 10.6).
- `mldsa44-ed25519` is a composite ML-DSA-44 + Ed25519 signature. It was
  experimental in 10.4 and is allowed for CA signatures in 10.6. It is not a
  default host key; verify both endpoints before relying on it.

### Secrets at rest

- AES-256-GCM with a versioned envelope, key rotation, and authenticated
  metadata.
- Do not read, print, or copy private keys, keystores, or decrypted secrets
  during a review. Detect presence by filename or header only.

## Certificates and public PKI (verified 2026-12)

- Chrome will not add traditional X.509 certificates containing post-quantum
  cryptography to its root store. Its Quantum-resistant Root Store (CQRS) is
  MTC-only.
- CA/B Forum ballot SC-106 (pure ML-DSA chains) was closed without merge on
  2026-10-21.
- Composite ML-DSA signatures are in the RFC Editor queue; no proposal for
  public TLS server certificates was found.
- Let's Encrypt targets MTC staging in late 2026 and production in 2027.
- Do not tell users to request ML-DSA public TLS certificates today. Use MTC
  where available; use ML-DSA in private PKI.

## 2026 lattice cryptanalysis

On 2026-11-30 Anthropic published four papers on a "galactic"
quasi-polynomial quantum algorithm against structured/module lattices, the
math behind ML-KEM and ML-DSA. At deployed parameters it is dramatically
slower than existing attacks and has no practical impact. The Cryptography
Incident Review Group and IBM Research recommend:

- Continue the post-quantum transition.
- Choose the highest security level the application can support.
- Use hybrids with diverse mathematical foundations.
- Build crypto agility so a scheme can be replaced quickly.
- Standardize additional diverse designs (for example HQC).

Do not change ML-KEM/ML-DSA parameters or abandon them because of this
research. Watch for follow-up cryptanalysis.

## False positives

- SHA-1/MD5 in cache keys, content digests, non-security checksums, and Git
  object IDs.
- AES-256-CBC: key size is fine, but prefer an AEAD mode for new code.
- HMAC-SHA256 / JWT HS256: symmetric; Grover only, 256-bit key is acceptable.
- bcrypt, scrypt, argon2, and PBKDF2 for password storage.
- TLS 1.3 with hybrid KEX even when the certificate is ECDSA.
- TOTP/HOTP HMAC-SHA1: protocol-defined and short-lived.

## Limits

- Never read, print, or copy private keys, keystores, or decrypted secrets.
- Do not scan forks, archived repositories, vendored dependencies, or
  generated code unless the user asks.
- Protocol-pinned algorithms need an upgrade path or mitigation, not a
  breaking change that the upstream application cannot consume.
- Verify current status before asserting dates or availability.

## Sources

- NIST IR 8547, *Transition to Post-Quantum Cryptography Standards* (final,
  October 2026).
- NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA).
- Cryptography Incident Review Group, *Initial Assessment of Anthropic's
  Findings on Lattice Cryptography* (2026-11-30).
- IBM Research, *What Anthropic's new research means for the security of
  post-quantum cryptography* (2026-12-01).
- Tenable, *Anthropic's lattice cryptography papers: FAQ* (2026-12-01).
- OpenSSH release notes 10.4 and 10.6, and <https://www.openssh.org/pq.html>.
- OpenSSL 3.5 and browser hybrid-KEX defaults (Chrome/Edge 131+, Firefox 132+,
  Safari/iOS 26/macOS 26).
- CA/Browser Forum and Chrome CQRS/MTC status (October–November 2026).
