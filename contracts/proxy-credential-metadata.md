# Internal proxy credential metadata

The PostgreSQL credential metadata readers accept one exact principal. Detail takes an exact credential ID; absent and foreign credentials yield the same empty result. Inventory takes a limit of 1 to 100 and an optional exclusive keyset cursor consisting of creation time and credential ID. Inventory sorts descending by creation time and then PostgreSQL C-collated ID.

Results contain credential and principal IDs, creation and expiry times, optional revocation time, and observational state. Revocation takes precedence over inclusive expiry at the supplied observation time. The queries do not select a digest or bearer or write any event. A caller must authorize the operation and durably audit it before exposing results. The readers do not establish a permission or verify a token.
