# Security Policy

## Reporting a vulnerability

Please report security vulnerabilities **privately** via GitHub Security Advisories:
<https://github.com/silasnetwin/openframe/security/advisories/new>

Do not open a public issue for security problems. We will acknowledge your report and work on a fix before disclosure.

## Scope / threat model

OpenFrame is a **local-first** desktop/dev tool. The server binds to `127.0.0.1` by default and is meant for use on your own machine:

- The REST API and WebSocket hub accept only loopback origins (see `server/src/security.ts`). Non-loopback browser origins are rejected.
- Optionally, set `OPENFRAME_HUB_TOKEN` on the server and pass the same token to MCP clients (`OPENFRAME_HUB_TOKEN` env) and the editor (`?token=…` on the page URL is **not** recommended — prefer the env/config route) to require a shared secret for WebSocket connections.
- Anyone who already has local code execution on your machine is outside this threat model — they can read your project files directly.

If you run the server on a non-loopback `HOST`, you are exposing project files on your network; do so only with a hub token set and on a trusted network.
