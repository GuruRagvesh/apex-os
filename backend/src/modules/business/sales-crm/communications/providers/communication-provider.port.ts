/**
 * Future LIVE delivery contract (plan 7.6). Types only: WP-19 contains no implementation of this port, no adapter and
 * no provider client, and nothing in the communications module imports a delivery mechanism. A later, separately
 * approved work package may implement it behind LIVE_DELIVERY_SUPPORTED, a per-channel allow-list and an explicit
 * `live` mode.
 */

/** Delivery vocabulary reserved for the LIVE phase. WP-19 only ever writes `logged_not_sent`. */
export type CommunicationDeliveryStatus = 'logged_not_sent' | 'queued' | 'sent' | 'delivered' | 'read' | 'failed' | 'unknown';

/** Safe failure categories; provider response bodies are never stored or returned. */
export type CommunicationFailureCategory = 'provider_unavailable' | 'provider_rejected' | 'destination_invalid' | 'timeout_unknown' | 'rate_limited' | 'configuration_missing';

export interface CommunicationDeliveryRequest {
  channel: 'email' | 'whatsapp' | 'teams';
  to: string | Array<{ type: 'user' | 'team' | 'department'; id: string }>;
  subject?: string;
  text: string;
  idempotencyKey: string;
}

export interface CommunicationDeliveryResult {
  status: CommunicationDeliveryStatus;
  providerRef?: string;
  failureCategory?: CommunicationFailureCategory;
}

export interface CommunicationProviderPort {
  deliver(request: CommunicationDeliveryRequest): Promise<CommunicationDeliveryResult>;
}
