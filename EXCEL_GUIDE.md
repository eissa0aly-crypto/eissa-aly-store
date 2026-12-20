# Excel (`.xlsx`) & CSV Import / Export Guide

The import/export engine (`src/worker/excel.ts`) runs purely inside Cloudflare Workers using `fflate` (OOXML ZIP generation/parsing) and UTF-8 BOM CSV formatting so **Arabic text opens cleanly in Microsoft Excel**.

## Supported Entities (9 Total)
| Entity | Export | Import | Key / Upsert Rule |
|--------|--------|--------|-------------------|
| `products` | `.xlsx` / `.csv` | Yes | Upsert by `sku` (new row if blank/unmatched) |
| `variants` | `.xlsx` / `.csv` | Yes | Upsert by `sku` (requires valid `product_slug` for inserts) |
| `inventory` | `.xlsx` / `.csv` | Yes | Update stock by `sku` or `product_slug` + logs movement |
| `brands` | `.xlsx` / `.csv` | Yes | Upsert by `slug` (`eissa-aly` cannot be deactivated) |
| `categories` | `.xlsx` / `.csv` | Yes | Upsert by `slug` |
| `customers` | `.xlsx` / `.csv` | Yes | Insert customer record |
| `orders` | `.xlsx` / `.csv` | **Export Only** | Audit integrity — excludes raw Rx files & secrets |
| `coupons` | `.xlsx` / `.csv` | Yes | Upsert by `code` |
| `shipping` | `.xlsx` / `.csv` | Yes | Update fee / free threshold by zone `code` |

## Recommended Workflow
1. Go to **Admin → Excel / CSV**.
2. Select the entity and click **XLSX Template** or **CSV Template**.
3. Fill your rows using **EGP decimal prices** (e.g., `2850.50`) — the server safely converts them to integer **piastres**.
4. Choose your `.xlsx` or `.csv` file (limits: **4 MB** file size, **500 rows** per batch).
5. Click **Preview & Validate** to inspect insert/update counts and row-level errors (duplicate SKUs, missing brand/category/product relations, invalid types/prices).
6. Click **Confirm Import** to apply valid rows non-destructively. All jobs are logged in `import_jobs`.

## Built-In Security Guards
- **Zip-Bomb Guard:** `.xlsx` decompressed entries are capped at 8 MB.
- **CSV Formula Injection Protection:** Exported cells beginning with `=`, `+`, `-`, `@`, `\t`, or `\r` are prefixed with `'`.
- **No Sensitive Data:** Password hashes, sessions, API keys, and raw prescription files are never exported.
