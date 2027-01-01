import {
  buildCreateInput,
  buildClientIPRules,
  buildPolicy,
  buildUpdateInput,
  clientIPRulesGate,
  clientIPRulesSummary,
  diffMode,
  emptyPolicyForm,
  errorsForTab,
  isCIDROrAddr,
  l4RouteKind,
  l4StatusBadge,
  mergeTabErrors,
  parseCIDRList,
  parseListenerPort,
  policyCapabilities,
  policySummary,
  routeActions,
  routeToFormState,
  tabErrors,
  tabForErrorKey,
  validateClientIPRules,
  validateL4Form,
  type L4ValidationInput,
} from './l4route';
import { EG110_NOTE_NEEDS, OPEN_GATE } from './eg110-gates';
import type { Route } from '@/types';

describe('policyCapabilities', () => {
  test('tcp gets circuit breaker + LB + health check', () => {
    expect(policyCapabilities('tcp')).toEqual({ loadBalancer: true, circuitBreaker: true, healthCheck: true });
  });
  test('udp gets LB only', () => {
    expect(policyCapabilities('udp')).toEqual({ loadBalancer: true, circuitBreaker: false, healthCheck: false });
  });
});

describe('buildPolicy', () => {
  const full = {
    ...emptyPolicyForm(),
    lbEnabled: true,
    lbType: 'LeastRequest' as const,
    cbEnabled: true,
    cbMaxConnections: '100',
    cbMaxRequestsPerConnection: '10',
    hcEnabled: true,
    hcInterval: '10s',
    hcTimeout: '1s',
  };

  test('tcp includes only maxConnections/maxRequestsPerConnection and a TCP active health check', () => {
    expect(buildPolicy('tcp', full)).toEqual({
      loadBalancer: { type: 'LeastRequest' },
      circuitBreaker: { maxConnections: 100, maxRequestsPerConnection: 10 },
      healthCheck: { active: { type: 'TCP', interval: '10s', timeout: '1s' } },
    });
  });

  test('udp drops circuit breaker and health check even if state was set before switching protocol', () => {
    expect(buildPolicy('udp', full)).toEqual({ loadBalancer: { type: 'LeastRequest' } });
  });

  test('returns undefined when nothing enabled', () => {
    expect(buildPolicy('tcp', emptyPolicyForm())).toBeUndefined();
  });
});

test('parseListenerPort accepts only 1-65535 integers', () => {
  expect(parseListenerPort('5432')).toBe(5432);
  expect(parseListenerPort('0')).toBeNull();
  expect(parseListenerPort('65536')).toBeNull();
  expect(parseListenerPort('80a')).toBeNull();
  expect(parseListenerPort('')).toBeNull();
});

test('buildCreateInput puts listenerPort in config with no L7 fields', () => {
  const input = buildCreateInput('s1', {
    name: 'db',
    description: '',
    teamId: 't1',
    protocol: 'tcp',
    listenerPort: 5432,
    backends: [{ namespace: 'ns', service: 'pg', port: '5432', weight: '100' }],
    policy: emptyPolicyForm(),
  });
  expect(input).toEqual({
    streamId: 's1',
    name: 'db',
    description: undefined,
    protocol: 'tcp',
    teamId: 't1',
    config: {
      matches: [],
      backends: [{ type: 'kubernetes', service: 'pg', namespace: 'ns', port: 5432, weight: 100 }],
      listenerPort: 5432,
    },
  });
});

describe('form tabs', () => {
  test('tabForErrorKey maps every validation key to its tab', () => {
    expect(['name', 'team', 'port'].map(tabForErrorKey)).toEqual(['basic', 'basic', 'basic']);
    expect(['backends', 'backend-0', 'backend-12'].map(tabForErrorKey)).toEqual(['backends', 'backends', 'backends']);
    expect(tabForErrorKey('cbMaxConnections')).toBe('policy');
  });
  test('tabErrors lists the tabs that hold a non-empty error, in tab order', () => {
    expect(tabErrors({})).toEqual([]);
    expect(tabErrors({ 'backend-1': 'x', port: 'y' })).toEqual(['basic', 'backends']);
    expect(tabErrors({ port: undefined, name: '' })).toEqual([]);
  });
  test('errorsForTab / mergeTabErrors replace only one tab', () => {
    const errs = { name: 'a', 'backend-0': 'b' };
    expect(errorsForTab(errs, 'basic')).toEqual({ name: 'a' });
    expect(mergeTabErrors(errs, 'basic', {})).toEqual({ 'backend-0': 'b' });
    expect(mergeTabErrors(errs, 'backends', { backends: 'c' })).toEqual({ name: 'a', backends: 'c' });
  });
});

describe('validateL4Form', () => {
  const ok = (): L4ValidationInput => ({
    isEdit: false,
    name: 'web',
    teamId: 't1',
    protocol: 'tcp',
    port: 6379,
    backends: [{ namespace: 'ns', service: 'pg', port: '5432', weight: '100' }],
  });
  test('a valid form has no errors', () => {
    expect(validateL4Form(ok())).toEqual({});
  });
  test('create requires name and team; edit does not', () => {
    expect(validateL4Form({ ...ok(), name: ' ', teamId: '' })).toEqual({
      name: 'Name is required',
      team: 'Owner team is required',
    });
    expect(validateL4Form({ ...ok(), isEdit: true, name: '', teamId: '' })).toEqual({});
  });
  test('port: a port must be selected', () => {
    expect(validateL4Form({ ...ok(), port: null }).port).toBe('Select a listener port');
    expect(validateL4Form({ ...ok(), port: 6379 }).port).toBeUndefined();
  });
  test('backends: none, incomplete, bad port, bad weight', () => {
    expect(validateL4Form({ ...ok(), backends: [] }).backends).toBe('At least one backend is required');
    const row = ok().backends[0];
    expect(validateL4Form({ ...ok(), backends: [{ ...row, service: '' }] })['backend-0']).toBe(
      'Namespace and service are required'
    );
    expect(validateL4Form({ ...ok(), backends: [{ ...row, port: '70000' }] })['backend-0']).toBe(
      'Backend port must be between 1 and 65535'
    );
    expect(validateL4Form({ ...ok(), backends: [{ ...row, weight: '101' }] })['backend-0']).toBe(
      'Weight must be between 0 and 100'
    );
    expect(validateL4Form({ ...ok(), backends: [{ ...row, weight: '' }] })).toEqual({});
  });
});

test('l4RouteKind', () => {
  expect(l4RouteKind('tcp')).toBe('TCPRoute');
  expect(l4RouteKind('UDP')).toBe('UDPRoute');
});

test('diffMode', () => {
  expect(diffMode(undefined, 'a')).toBe('create');
  expect(diffMode('a', 'b')).toBe('update');
  expect(diffMode('a', '')).toBe('delete');
  expect(diffMode('', undefined)).toBeNull();
});

test('l4StatusBadge', () => {
  expect(l4StatusBadge('active')).toEqual({ variant: 'success', label: 'Active' });
  expect(l4StatusBadge('approved')).toEqual({ variant: 'info', label: 'Approved - Ready to Deploy' });
  expect(l4StatusBadge('pending_deploy')).toEqual({ variant: 'info', label: 'Pending Deploy' });
  expect(l4StatusBadge('pending_update')).toEqual({ variant: 'warning', label: 'Pending Approval' });
  expect(l4StatusBadge('pending')).toEqual({ variant: 'warning', label: 'Pending' });
  expect(l4StatusBadge('rejected')).toEqual({ variant: 'error', label: 'Rejected' });
  expect(l4StatusBadge('error')).toEqual({ variant: 'error', label: 'Error' });
  expect(l4StatusBadge('weird')).toEqual({ variant: 'default', label: 'weird' });
});

test('routeActions mirrors the HTTP route detail gates', () => {
  expect(routeActions('active', true)).toEqual({ canEdit: true, canDelete: true, canDeploy: false, awaitingApproval: false });
  expect(routeActions('active', false)).toEqual({ canEdit: false, canDelete: false, canDeploy: false, awaitingApproval: false });
  expect(routeActions('pending_update', true)).toEqual({ canEdit: false, canDelete: false, canDeploy: false, awaitingApproval: true });
  expect(routeActions('approved', true)).toEqual({ canEdit: false, canDelete: false, canDeploy: true, awaitingApproval: false });
  expect(routeActions('pending_deploy', false).canDeploy).toBe(true);
  expect(routeActions('rejected', true)).toEqual({ canEdit: true, canDelete: true, canDeploy: false, awaitingApproval: false });
});

test('policySummary', () => {
  expect(policySummary(undefined)).toEqual([]);
  expect(
    policySummary({
      loadBalancer: { type: 'LeastRequest' },
      circuitBreaker: { maxConnections: 100, maxRequestsPerConnection: 10 },
      healthCheck: { active: { type: 'TCP', interval: '10s', timeout: '1s', unhealthyThreshold: 3, healthyThreshold: 2 } },
    })
  ).toEqual([
    'Load balancing: LeastRequest',
    'Circuit breaker: max 100 connections, max 10 requests per connection',
    'Health check: TCP active, every 10s, timeout 1s, unhealthy after 3, healthy after 2',
  ]);
  expect(policySummary({ circuitBreaker: {} })).toEqual(['Circuit breaker: defaults']);
});

describe('client IP rules', () => {
  const form = (ipAllow: string, ipDeny: string) => ({ ...emptyPolicyForm(), ipAllow, ipDeny });
  const values = (policy: ReturnType<typeof emptyPolicyForm>) => ({
    name: 'db',
    description: '',
    teamId: 't1',
    protocol: 'tcp' as const,
    listenerPort: 5432,
    backends: [{ namespace: 'ns', service: 'pg', port: '5432', weight: '100' }],
    policy,
  });

  test('parseCIDRList splits on whitespace and commas and drops empties', () => {
    expect(parseCIDRList(' 10.0.0.1, 10.0.0.2\n\n::1 ,')).toEqual(['10.0.0.1', '10.0.0.2', '::1']);
    expect(parseCIDRList('')).toEqual([]);
  });

  test.each(['10.0.0.0/8', '10.1.2.3', '0.0.0.0/0', '2001:db8::/32', '::1'])('isCIDROrAddr accepts %s', (e) => {
    expect(isCIDROrAddr(e)).toBe(true);
  });

  test.each([
    '10.0.0.0/33',
    '256.1.1.1',
    '10.0.0',
    '+1.0.0.1',
    '10.0.0.0/',
    '10.0.0.0/8/8',
    '2001:db8::/129',
    'fe80::1%eth0',
    '::1]?x',
    'abc',
    '',
  ])('isCIDROrAddr rejects "%s"', (e) => {
    expect(isCIDROrAddr(e)).toBe(false);
  });

  test('validate: empty and valid lists have no errors', () => {
    expect(validateClientIPRules(form('', ''))).toEqual({});
    expect(validateClientIPRules(form('10.0.0.0/8', '10.1.0.0/16'))).toEqual({});
  });

  test('validate: invalid entry', () => {
    expect(validateClientIPRules({ ipAllow: '10.0.0.0/8\nnope', ipDeny: '' })).toEqual({
      ipAllow: '"nope" is not an IP address or CIDR',
    });
  });

  test('validate: at most 100 entries per list', () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => `10.0.0.${i}`).join('\n');
    expect(validateClientIPRules(form(list(100), ''))).toEqual({});
    expect(validateClientIPRules(form(list(101), '')).ipAllow).toBe('At most 100 entries');
  });

  test('validate: duplicates, case-insensitively', () => {
    expect(validateClientIPRules(form('', '10.0.0.1, 10.0.0.1')).ipDeny).toMatch(/duplicate/i);
    expect(validateClientIPRules(form('2001:DB8::1 2001:db8::1', '')).ipAllow).toBe('Duplicate entry 2001:db8::1');
  });

  test('validate: an entry cannot be in both lists', () => {
    expect(validateClientIPRules({ ipAllow: '10.0.0.0/8', ipDeny: '10.0.0.0/8' }).ipDeny).toBe(
      '10.0.0.0/8 is in both lists'
    );
    expect(validateClientIPRules(form('2001:db8::1', '2001:DB8::1')).ipDeny).toBe('2001:DB8::1 is in both lists');
  });

  test('build: nothing, both lists, one list', () => {
    expect(buildClientIPRules({ ...emptyPolicyForm() })).toBeUndefined();
    expect(buildClientIPRules(form('10.0.0.0/8\n192.168.0.0/16', '10.1.0.0/16'))).toEqual({
      allow: ['10.0.0.0/8', '192.168.0.0/16'],
      deny: ['10.1.0.0/16'],
    });
    expect(buildClientIPRules(form('', '10.1.0.0/16'))).toStrictEqual({ deny: ['10.1.0.0/16'] });
  });

  test('create and update payloads carry the rules in config', () => {
    const v = values(form('10.0.0.0/8', ''));
    expect(buildCreateInput('s1', v).config.clientIPRules).toEqual({ allow: ['10.0.0.0/8'] });
    expect(buildUpdateInput(v).config?.clientIPRules).toEqual({ allow: ['10.0.0.0/8'] });
  });

  test('with no rules the clientIPRules key is absent', () => {
    const v = values(emptyPolicyForm());
    expect(buildCreateInput('s1', v).config).not.toHaveProperty('clientIPRules');
    expect(buildUpdateInput(v).config).not.toHaveProperty('clientIPRules');
  });

  test('routeToFormState hydrates the textareas', () => {
    const route = {
      config: {
        matches: [],
        backends: [],
        listenerPort: 5432,
        clientIPRules: { allow: ['10.0.0.0/8', '10.2.0.0/16'] },
      },
    } as unknown as Route;
    const { policy } = routeToFormState(route);
    expect(policy.ipAllow).toBe('10.0.0.0/8\n10.2.0.0/16');
    expect(policy.ipDeny).toBe('');
  });

  test('gate: TCP is always open, UDP needs the capability', () => {
    expect(clientIPRulesGate('tcp', null, false)).toEqual(OPEN_GATE);
    expect(
      clientIPRulesGate(
        'udp',
        { rateLimitAvailable: true, udpClientIPRulesAvailable: false, envoyGatewayVersionKnown: true },
        false
      )
    ).toEqual({ available: false, note: EG110_NOTE_NEEDS });
  });

  test('summary', () => {
    expect(clientIPRulesSummary(undefined)).toEqual([]);
    expect(clientIPRulesSummary({ allow: ['10.0.0.0/8'], deny: ['10.1.0.0/16'] })).toEqual([
      'Allowed: 10.0.0.0/8',
      'Denied: 10.1.0.0/16',
    ]);
  });

  test('errors belong to the policy tab', () => {
    expect(['ipAllow', 'ipDeny'].map(tabForErrorKey)).toEqual(['policy', 'policy']);
  });
});
