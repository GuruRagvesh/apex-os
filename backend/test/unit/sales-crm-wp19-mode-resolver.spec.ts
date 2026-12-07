import { CommunicationModeResolver, LIVE_DELIVERY_SUPPORTED, resolveCommunicationMode } from '../../src/modules/business/sales-crm/communications/communication-mode.resolver';

/**
 * WP-19 mode matrix (D-19.3). The configuration value is set and restored here; it is never printed.
 */
const SETTING = 'SALES_CRM_COMMS_MODE';
const PROVIDER_NAMES = [
  'MICROSOFT_TENANT_ID', 'MICROSOFT_CLIENT_ID', 'MICROSOFT_CLIENT_SECRET', 'RESEND_API_KEY', 'RESEND_FROM_EMAIL',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_ACCESS_TOKEN',
  'TEAMS_WEBHOOK_URL', 'MS_TEAMS_WEBHOOK_URL', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY',
];

describe('WP-19 communication mode', () => {
  const saved: Record<string, string | undefined> = {};
  beforeEach(() => { for (const name of [SETTING, ...PROVIDER_NAMES]) saved[name] = process.env[name]; });
  afterEach(() => {
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
  });

  it('LIVE delivery is compiled out of this build', () => {
    expect(LIVE_DELIVERY_SUPPORTED).toBe(false);
  });

  it.each([
    [undefined, 'LOG_ONLY', 'default'],
    ['', 'LOG_ONLY', 'default'],
    ['   ', 'LOG_ONLY', 'default'],
    ['log-only', 'LOG_ONLY', 'configured'],
    ['LOG-ONLY', 'LOG_ONLY', 'configured'],
    ['disabled', 'DISABLED', 'disabled'],
    [' Disabled ', 'DISABLED', 'disabled'],
    ['live', 'LOG_ONLY', 'live_not_available'],
    ['LIVE', 'LOG_ONLY', 'live_not_available'],
    ['on', 'DISABLED', 'invalid_configuration'],
    ['true', 'DISABLED', 'invalid_configuration'],
    ['log_only', 'DISABLED', 'invalid_configuration'],
    ['live-ish', 'DISABLED', 'invalid_configuration'],
  ])('pure resolution of %p -> %s (%s)', (raw, mode, reason) => {
    const resolved = resolveCommunicationMode(raw as any);
    expect(resolved).toEqual({ mode, reason, liveDeliveryAvailable: false });
  });

  it('the LIVE gate itself: only an explicit build flag could ever return LIVE', () => {
    expect(resolveCommunicationMode('live', true).mode).toBe('LIVE');
    expect(resolveCommunicationMode('live', false).mode).toBe('LOG_ONLY');
  });

  it.each([
    ['missing', undefined, 'LOG_ONLY'],
    ['disabled', 'disabled', 'DISABLED'],
    ['live', 'live', 'LOG_ONLY'],
    ['invalid', 'garbage', 'DISABLED'],
  ])('the injectable resolver reads the setting per call: %s', (_label, value, mode) => {
    if (value === undefined) delete process.env[SETTING]; else process.env[SETTING] = value;
    const resolver = new CommunicationModeResolver();
    expect(resolver.resolve().mode).toBe(mode);
    expect(resolver.resolve().liveDeliveryAvailable).toBe(false);
  });

  it('provider credential names never change the mode, even with live requested', () => {
    for (const name of PROVIDER_NAMES) process.env[name] = 'dummy-value-for-test';
    const resolver = new CommunicationModeResolver();
    delete process.env[SETTING];
    expect(resolver.resolve().mode).toBe('LOG_ONLY');
    process.env[SETTING] = 'live';
    expect(resolver.resolve()).toEqual({ mode: 'LOG_ONLY', reason: 'live_not_available', liveDeliveryAvailable: false });
  });

  it('a configuration change applies on the next call without a restart', () => {
    const resolver = new CommunicationModeResolver();
    process.env[SETTING] = 'disabled';
    expect(resolver.resolve().mode).toBe('DISABLED');
    process.env[SETTING] = 'log-only';
    expect(resolver.resolve().mode).toBe('LOG_ONLY');
  });
});
