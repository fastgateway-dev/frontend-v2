import { isMLDSA, MLDSA_ACME_HINT } from './key-spec';
import type { ProjectPermissions, ManagedCertStatus, IssuerStatus, IssuerType, CertDistStatus, CreateCertificateInput } from '@/types';

export function hasCertPerm(perms: ProjectPermissions | null | undefined, perm: string): boolean {
  return !!perms && (perms.isOwner || perms.isProjectAdmin || perms.permissions.includes(perm));
}

type BadgeVariant = 'default' | 'success' | 'warning' | 'error' | 'info';
export interface BadgeSpec { label: string; variant: BadgeVariant; }

export function certStatusBadge(s: ManagedCertStatus): BadgeSpec {
  switch (s) {
    case 'ready': return { label: 'Ready', variant: 'success' };
    case 'issuing': return { label: 'Issuing', variant: 'info' };
    case 'error': return { label: 'Error', variant: 'error' };
    default: return { label: 'Pending', variant: 'warning' };
  }
}
export function issuerStatusBadge(s: IssuerStatus): BadgeSpec {
  switch (s) {
    case 'ready': return { label: 'Ready', variant: 'success' };
    case 'error': return { label: 'Error', variant: 'error' };
    default: return { label: 'Pending', variant: 'warning' };
  }
}
export function distStatusBadge(s: CertDistStatus): BadgeSpec {
  switch (s) {
    case 'synced': return { label: 'Synced', variant: 'success' };
    case 'error': return { label: 'Error', variant: 'error' };
    default: return { label: 'Pending', variant: 'warning' };
  }
}

export function validateCreateCertificate(
  input: CreateCertificateInput,
  issuerType?: IssuerType
): Record<string, string> {
  const errors: Record<string, string> = {};
  if (isMLDSA(input.keyAlgorithm) && issuerType && issuerType !== 'self_signed_ca') {
    errors.keyAlgorithm = MLDSA_ACME_HINT;
  }
  if (!input.name.trim()) errors.name = 'Name is required';
  if (!input.issuerId) errors.issuerId = 'Select an issuer';
  if (input.usage === 'server') {
    if (!input.dnsNames || input.dnsNames.length === 0) errors.dnsNames = 'Add at least one DNS name';
  } else if (input.keyMode === 'csr') {
    if (!input.csr || !input.csr.trim()) errors.csr = 'CSR PEM is required';
  } else {
    const hasSubject = !!input.subject && !!input.subject.trim();
    const hasUriSans = !!input.uriSans && input.uriSans.length > 0;
    if (!hasSubject && !hasUriSans) {
      errors.subject = 'Subject or at least one URI SAN is required for a client certificate';
    }
  }
  return errors;
}
