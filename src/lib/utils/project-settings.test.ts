import { canEditProjectSettings, metricsSecretRequired } from './project-settings';
import type { ProjectPermissions } from '@/types';

const perms = (over: Partial<ProjectPermissions>): ProjectPermissions => ({
  canManageDomainTemplates: false, canManageDomains: false, canManageTeams: false,
  canCreateRoutes: false, canApproveRoutes: false, canViewAudit: false,
  permissions: [], isOwner: false, isProjectAdmin: false, ...over,
});

test('canEditProjectSettings: owner and project admin only', () => {
  expect(canEditProjectSettings(perms({ isOwner: true }))).toBe(true);
  expect(canEditProjectSettings(perms({ isProjectAdmin: true }))).toBe(true);
  // A team member with every team permission still cannot change project settings.
  expect(canEditProjectSettings(perms({ canManageDomains: true, canManageTeams: true, permissions: ['route.approve'] }))).toBe(false);
});

test('metricsSecretRequired: unchanged URL keeps the stored secret', () => {
  expect(metricsSecretRequired('https://prom.example', 'https://prom.example', 'bearer')).toBeNull();
  expect(metricsSecretRequired('https://prom.example', 'https://prom.example', 'basic')).toBeNull();
});

test('metricsSecretRequired: a changed URL needs the secret for its auth type', () => {
  expect(metricsSecretRequired('https://prom.example', 'https://prom2.example', 'bearer')).toBe('token');
  expect(metricsSecretRequired('https://prom.example', 'https://prom2.example', 'basic')).toBe('password');
  // Setting a URL for the first time counts as a change.
  expect(metricsSecretRequired('', 'https://prom.example', 'bearer')).toBe('token');
});

test('metricsSecretRequired: no secret for auth none or when clearing the URL', () => {
  expect(metricsSecretRequired('https://prom.example', 'https://prom2.example', 'none')).toBeNull();
  expect(metricsSecretRequired('https://prom.example', '', 'bearer')).toBeNull();
});
