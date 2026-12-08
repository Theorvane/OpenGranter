# Approved SSO management operations transport

`authorizeSso` accepts a caller-supplied management access token, finite trusted expiry in Unix milliseconds, and a trusted Fetch-compatible same-origin request port. It forwards that bearer for the canonical identity, model, usage, and audit reads, and the two existing token mutation endpoints. Requests outside that scope are rejected before transport. The routing configuration API requires its existing separate authority.

The adapter omits cookies, rejects redirects, disables caching, and bounds the credential to the active operations session. A replacement, clear, expiry, fresh server denial, or page exit aborts the adapter and drops its in-memory credential. The canonical operations session checks streamed responses throughout delivery. The server still authenticates every request and retains its authorization and durable audit duties. Aborting requests cannot reverse an accepted mutation or revoke an issued token.
