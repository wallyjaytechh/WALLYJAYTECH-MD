# Security Policy — WALLYJAYTECH-MD

## Overview
This document outlines the security policy, supported versions, vulnerability reporting process, and operational safety guidelines for **WALLYJAYTECH-MD** and its web portal (`https://wallyjaytech-md.online`).

## Supported Versions
Security patches and updates are provided for the following releases:

| Version / Branch | Supported | Notes |
| --- | --- | --- |
| `main` (latest release) | Yes | Actively maintained with security and stability fixes |
| Tagged releases (latest minor) | Yes | Receives critical patches until superseded |
| Older forks / unmaintained branches | No | Upgrade to `main` before reporting issues |

## Reporting a Vulnerability
**Please do not disclose security vulnerabilities in public GitHub Issues, pull requests, or discussions.**

Send reports privately to:
- **Email:** `support@wallyjaytech-md.online`
- **Subject Line:** `[SECURITY] WALLYJAYTECH-MD — <short summary>`

### What to Include
To help reproduce and resolve the issue quickly, include:
1. Affected component, route, command, or file path.
2. Step-by-step reproduction details or proof of concept (avoid impacting other users).
3. Potential impact (e.g., auth bypass, session exposure, XSS, SSRF, data leak).
4. Any suggested remediation or patch notes.

### Response & Disclosure Targets
- **Acknowledgment:** Within 72 hours of receipt.
- **Triage & Fix:** Prioritized by severity; coordinated patches are prepared before public disclosure.
- **Credit:** Researchers who follow responsible disclosure may request credit in release notes or advisories.

## Scope
### In Scope
- Web dashboard authentication, session handling, and access control (`wallyjaytech-md.online`).
- API routes, webhook handling, and database row-level / permission boundaries.
- Bot runtime configuration, command execution boundaries, and credential handling.

### Out of Scope
- Denial-of-service (DoS/DDoS) or volumetric load testing against live infrastructure.
- Social engineering, phishing, or physical attacks against staff or users.
- Vulnerabilities in third-party services (e.g., upstream messaging clients, payment processors, DNS providers) unless caused by improper integration in this repository.
- Reports generated solely by automated scanners without a verified impact path.

## Self-Hosting & User Safety Guidelines
- **Secrets & Environment Variables:** Never commit `.env`, API keys, service-role keys, database passwords, or session files to Git. Rotate exposed credentials immediately.
- **WhatsApp / Messaging Account Safety:** Pairing codes, QR sessions, and automation scripts carry third-party platform enforcement risks. Avoid using primary personal/banking numbers for experimental bots, and verify code diffs before running untrusted updates.
- **Dependencies:** Keep Node.js/runtime packages updated and audit pull requests before merging.

## Related Documentation
- Terms of Service: `https://wallyjaytech-md.online/terms`
- Privacy Policy: `https://wallyjaytech-md.online/privacy`
- Support & Contact: `https://wallyjaytech-md.online/contact`
