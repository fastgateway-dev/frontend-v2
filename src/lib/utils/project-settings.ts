import type { ProjectPermissions } from '@/types';

export type MetricsAuthType = 'none' | 'bearer' | 'basic';

// Project settings (approval flags, observability, connection tests) are
// owner or project admin only; the backend answers 403 to anyone else.
export const canEditProjectSettings = (perms: ProjectPermissions): boolean =>
  perms.isOwner || perms.isProjectAdmin;

// Which metrics secret must be re-entered before saving, or null if none.
// Mirrors the backend rule: a stored secret is bound to its endpoint, so
// moving to a new URL with bearer or basic auth needs the secret again.
// Clearing the URL or using auth "none" needs no secret.
export const metricsSecretRequired = (
  savedUrl: string,
  url: string,
  authType: MetricsAuthType,
): 'token' | 'password' | null => {
  if (url === '' || url === savedUrl) return null;
  if (authType === 'bearer') return 'token';
  if (authType === 'basic') return 'password';
  return null;
};
