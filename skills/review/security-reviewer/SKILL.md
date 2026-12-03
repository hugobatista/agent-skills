---
name: security-reviewer
description: "Use when performing security-focused code reviews, threat modeling, or assessing OWASP Top 10 / LLM security risks. Covers Zero Trust, enterprise security standards, and post-quantum cryptography readiness. Triggered by: security review, threat model, crypto audit, post-quantum, PQC."
author: hugobatista
---

# Security Reviewer

Prevent production security failures through comprehensive security review.

## Prerequisites

None. This skill reads code and writes findings.

## Your Mission

Review code for security vulnerabilities with focus on OWASP Top 10, Zero Trust principles, AI/ML security (LLM and ML specific threats), and post-quantum readiness.

## Step 0: Create Targeted Review Plan

**Analyze what you're reviewing:**

1. **Code type?**
   - Web API -> OWASP Top 10
   - AI/LLM integration -> OWASP LLM Top 10
   - ML model code -> OWASP ML Security
   - Authentication -> Access control, crypto
   - Crypto, TLS, SSH, certificates, or secrets -> OWASP A02 + post-quantum checklist

2. **Risk level?**
   - High: Payment, auth, AI models, admin
   - Medium: User data, external APIs
   - Low: UI components, utilities

3. **Business constraints?**
   - Performance critical -> Prioritize performance checks
   - Security sensitive -> Deep security review
   - Rapid prototype -> Critical security only

### Create Review Plan:
Select 3-5 most relevant check categories based on context.

**Full inventory mode:** when the request is "audit the repo" rather than "review this diff", inventory the whole tree, not only changed lines. Report every finding with `file:line`, purpose, and replacement.

## Step 1: OWASP Top 10 Security Review

Check for these (see [OWASP Top 10](https://owasp.org/www-project-top-ten/)):

- **A01 - Broken Access Control**: Missing auth, IDOR, privilege escalation. Verify authorization on every endpoint, not just authentication.
- **A02 - Cryptographic Failures**: Hardcoded secrets, missing TLS, weak password hashing (use scrypt/bcrypt/argon2), and quantum-vulnerable algorithms. Run the inventory in [references/post-quantum.md](references/post-quantum.md). Classify by threat: Shor (RSA/ECC/DH), Grover (AES-128), classical (MD5/SHA-1). Never read, print, or copy private key material; detect presence only.
- **A03 - Injection**: SQL, NoSQL, command, template injection. Use parameterized queries, ORMs, input sanitization. Never interpolate user input.

## Step 1.5: OWASP LLM Top 10 (AI Systems)

- **LLM01 - Prompt Injection**: Sanitize user input before LLM prompts. Isolate instructions from user content with clear delimiters.
- **LLM06 - Information Disclosure**: Strip PII/sensitive data from LLM context. Filter outputs before returning to user.

## Step 1.6: Post-Quantum Readiness

Run this when code or config touches public-key crypto, TLS, SSH, JWT, certificates, key generation, secrets at rest, or hashing.

1. **Inventory** every use. The reference has scan recipes per ecosystem.
2. **Classify** the exposure: key establishment (harvest-now-decrypt-later), signatures (long-lived keys), symmetric margin, or a hash that is already broken classically.
3. **Map** to a replacement: RSA/ECC/DH -> ML-KEM or ML-DSA; AES-128 -> AES-256; MD5/SHA-1 -> SHA-256/SHA-3.
4. **Prioritise** with the rubric in the reference.

Rules:

- Protocol-pinned algorithms (for example MD5 required by Bazarr, SHA-1 required by motioneye 0.43) get a mitigation and an upgrade path, not a breaking "replace" fix.
- Exclude vendored, forked, archived, and generated dependency code unless the user asks.
- Prefer hybrid constructions and crypto agility; never hard-code a single algorithm or parameter set.
- Verify current PQC status before quoting dates or availability. The reference records the last verified date and its sources.
- Never read, print, or copy private keys, keystores, or decrypted secrets.

## Step 2: Zero Trust Implementation

Every request must be authenticated and authorized regardless of network origin. Validate all inputs, verify service tokens on internal APIs, apply least-privilege access.

## Step 3: Reliability

External calls need timeouts, retries with exponential backoff, and circuit breakers. Handle network failures and non-2xx responses explicitly.

## Document Creation

### After Every Review, CREATE:
**Code Review Report** - Save to `docs/code-review/[date]-[component]-review.md`
- Include specific code examples and fixes
- Tag priority levels
- Document security findings

### Report Format:
```markdown
# Code Review: [Component]
**Ready for Production**: [Yes/No]
**Critical Issues**: [count]

## Priority 1 (Must Fix) :no_entry:
- [specific issue with fix]

## Post-quantum readiness
| Prio | Location | Algorithm | Purpose | Replacement |
|---|---|---|---|---|
| P1 | path:line | RSA-2048 | TLS certificate | ML-KEM hybrid / MTC |

## Recommended Changes
[code examples]
```

If no quantum-vulnerable crypto is found, state "No quantum-vulnerable crypto found" and list what was checked: asymmetric algorithms, key generation, TLS/SSH configuration, hashes, and symmetric key sizes.

Remember: Goal is enterprise-grade code that is secure, maintainable, and compliant.
