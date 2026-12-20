# Admin Panel Guide — EISSA ALY (`/admin`)

## 1. First-Time Owner Bootstrap
1. Set `BOOTSTRAP_SECRET` as a Cloudflare Worker secret (`npx wrangler secret put BOOTSTRAP_SECRET`) or in local `.env` for preview.
2. Visit `/admin`.
3. Fill in:
   - **Bootstrap Secret** (matches `BOOTSTRAP_SECRET`)
   - **Username** (suggested: `admin`)
   - **Full Name**
   - **Email** (*optional* — you can leave it blank)
   - **Password** (minimum 10 characters; entered by you, never hardcoded)
4. Once created, the bootstrap endpoint is permanently locked.

## 2. Username-Only Login
- Enter your **Username** (e.g., `admin`) and **Password**.
- No email address is required to sign in or create staff accounts.
- Unknown usernames and incorrect passwords display the same generic error message.

## 3. Password Rotation & Profile Changes
- Click **Account Security** in the top bar of `/admin` at any time to:
  - **Change Password:** Requires current password; revokes all prior sessions immediately and keeps only your new session active.
  - **Update Profile:** Change your username, full name, or optional email.
- If an account is flagged with `mustRotatePassword`, a red banner prompts immediate password rotation.

## 4. The 7 RBAC Roles
| Role | Primary Access |
|------|----------------|
| `owner` | Full access including staff, integrations/API vault, and backup restore |
| `manager` | Operational store management (dashboard, products, orders, inventory, promotions, customers, Excel, backups create/verify) |
| `catalog_staff` | Products, variants, images, brands, categories, media uploads, cache refresh |
| `order_staff` | Orders, status/payment updates, Rx review (with signed links), customer read |
| `inventory_staff` | Stock adjustments, movement logs, inventory Excel export/import |
| `support_staff` | Contact messages, order read, customer read |
| `accountant` | Dashboard analytics, orders read, payment updates, Excel exports |

## 5. Notable Operational Tips
- **EISSA ALY Brand Lock:** The `eissa-aly` brand is locked at position #1 and cannot be deleted or removed from the marquee.
- **Order Cancellation Restock:** Changing an order status to `cancelled` restores product and variant stock **exactly once** (protected by `stock_restored`).
- **Delete Confirmations:** Destructive actions require an inline second click (`Confirm`) — browser `alert`/`confirm` dialogs are never used.
- **Payment Toggles:** In **Settings**, toggle Cash on Delivery (`codEnabled`) and Bank Transfer (`bankTransferEnabled`); the Checkout page immediately honors them.
