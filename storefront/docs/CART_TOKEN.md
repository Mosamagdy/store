# Cart token decision (QA-0032)

**Decision (Wave C):** keep guest cart identity as `exir_cart_token` in
`localStorage`, sent as `x-cart-token` on API / BFF calls.

**Rationale**

- Guest carts must survive full-page Paymob redirects and multi-tab browsing
  without a prior BFF hop to mint an httpOnly cookie.
- Moving to httpOnly-only would require a dedicated BFF cart-bootstrap endpoint,
  CSRF on every cart mutation, and a migration for existing guest tokens — higher
  risk mid-hardening than documenting XSS residual risk.

**Residual risk:** XSS can read `localStorage` and hijack a guest cart. Mitigations
already in place: CSP (QA-0034), BFF header allowlist (QA-0012), no third-party
scripts in prod CSP.

**Future:** optional httpOnly `sf_cart` set via BFF on first cart write, with
localStorage kept only as a migration fallback for one release.
