/** How an account signs in, by its authProvider. Accounts with a password are not here. */
export const AUTH_LABELS: Record<string, string> = { oidc: 'SSO', jwt: 'Proxy' };
