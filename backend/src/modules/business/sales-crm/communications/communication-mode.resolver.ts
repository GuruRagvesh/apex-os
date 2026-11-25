import { Injectable } from '@nestjs/common';
import { CommunicationMode } from './communication.constants';

/**
 * Communication mode (plan section 6, D-19.3).
 *
 * LIVE delivery is compiled out of WP-19: while this constant is false no configuration can produce LIVE. Turning it
 * on needs a later approved work package with a delivery adapter; it is never automatic.
 */
export const LIVE_DELIVERY_SUPPORTED = false;

/** The only configuration name the resolver reads. Its value is parsed and never logged or returned. */
const MODE_SETTING = 'SALES_CRM_COMMS_MODE';

export type CommunicationModeReason = 'default' | 'configured' | 'disabled' | 'live_not_available' | 'invalid_configuration';

export interface ResolvedCommunicationMode {
  mode: Exclude<CommunicationMode, 'LIVE'> | 'LIVE';
  reason: CommunicationModeReason;
  liveDeliveryAvailable: boolean;
}

/**
 * Pure resolution:
 *   missing or empty -> LOG_ONLY (default)
 *   log-only         -> LOG_ONLY
 *   disabled         -> DISABLED
 *   live             -> LOG_ONLY while LIVE is not supported (fail closed, never silently LIVE)
 *   anything else    -> DISABLED (misconfiguration is visible, never permissive)
 * Provider credentials are never an input, so their presence cannot change the mode.
 */
export function resolveCommunicationMode(raw: string | undefined | null, liveSupported: boolean = LIVE_DELIVERY_SUPPORTED): ResolvedCommunicationMode {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!value) return { mode: 'LOG_ONLY', reason: 'default', liveDeliveryAvailable: false };
  if (value === 'log-only') return { mode: 'LOG_ONLY', reason: 'configured', liveDeliveryAvailable: false };
  if (value === 'disabled') return { mode: 'DISABLED', reason: 'disabled', liveDeliveryAvailable: false };
  if (value === 'live') {
    // WP-19 never reaches this branch with liveSupported true; the parameter exists so the gate itself is testable.
    return liveSupported ? { mode: 'LIVE', reason: 'configured', liveDeliveryAvailable: true } : { mode: 'LOG_ONLY', reason: 'live_not_available', liveDeliveryAvailable: false };
  }
  return { mode: 'DISABLED', reason: 'invalid_configuration', liveDeliveryAvailable: false };
}

/** Evaluated per call, so a configuration change applies without a restart in tests and on the next process start. */
@Injectable()
export class CommunicationModeResolver {
  resolve(): ResolvedCommunicationMode {
    const resolved = resolveCommunicationMode(process.env[MODE_SETTING]);
    // Defence in depth: whatever the parser says, this build never returns LIVE.
    if (resolved.mode === 'LIVE' && !LIVE_DELIVERY_SUPPORTED) return { mode: 'LOG_ONLY', reason: 'live_not_available', liveDeliveryAvailable: false };
    return resolved;
  }
}
