// Typed client for the projects overview (insights dashboard 05). One request per page.
import { api, unwrap as r } from '@apex/shared-auth';
import type { InsightsEnvelope } from '../insights-types';
import type { ProjectsData } from './projects-types';

export const getProjectsOverview = () => r<InsightsEnvelope<ProjectsData>>(api.get('/insights/projects'));

export const projectsOverviewKey = () => ['insights', 'projects', 'current'] as const;
