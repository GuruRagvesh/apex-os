import { CommunicationModeResolver } from './communication-mode.resolver';
import { CommunicationRenderContextService } from './communication-render-context.service';
import { CommunicationTemplatesReader } from './communication-templates.reader';
import { CommunicationsService } from './communications.service';

/** WP-19 providers. Deliberately no delivery adapter: LOG_ONLY needs none, and LIVE is not in this build. */
export const COMMUNICATION_PROVIDERS = [CommunicationModeResolver, CommunicationTemplatesReader, CommunicationRenderContextService, CommunicationsService];
