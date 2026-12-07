# Whole filtered history CSV

An explicit caller-owned action collects canonical Usage or Audit CSV pages from the beginning of the applied filter scope. The displayed page cursor is ignored. Each page uses the existing authorized server request and audit path. This action does not take a consistent database snapshot.

The default bounds are 50 pages, 8 MiB of UTF-8 output, and 60 seconds total. Callers may choose integer bounds up to 100 pages, 8 MiB, or 120 seconds. Unsupported options fail before transport. The action keeps one matching header, strips optional page BOMs, and preserves quoted row data. Cyclic or invalid continuations, changed headers, nonterminal pages without rows, denial, failures, deadline and cancellation return no partial result.

The caller must abort on departure, logout, expiry or identity replacement, and discard any retained completed result when authority is retired. No download occurs automatically.
