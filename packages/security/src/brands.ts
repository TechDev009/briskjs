declare const SAFE_URL_BRAND: unique symbol;
declare const TRUSTED_HTML_BRAND: unique symbol;
declare const SAFE_PROP_KEY_BRAND: unique symbol;
declare const VERIFIED_VNODE_BRAND: unique symbol;

export type SafeUrl = string & { readonly [SAFE_URL_BRAND]: true };
export type TrustedHtml = string & { readonly [TRUSTED_HTML_BRAND]: true };
export type SafePropKey = string & { readonly [SAFE_PROP_KEY_BRAND]: true };
export type VerifiedVNodeBrand = { readonly [VERIFIED_VNODE_BRAND]: true };
