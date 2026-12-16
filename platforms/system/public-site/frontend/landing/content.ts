// All public-site copy in one place, so wording changes never touch layout code.
// Rule: only claim what Apex does today. Demos use sample data and say so.

export const CONTACT_EMAIL = 'tejas.kadam@technoedgels.com';

export const NAV_LINKS = [
  { label: 'Home', href: '#intro' },
  { label: 'Explore', href: '#explore' },
  { label: 'Features', href: '#deal' },
  { label: 'Workspace', href: '#workspace' },
  { label: 'Demo', href: '#demo' },
  { label: 'Contact', href: '#contact' },
] as const;

export const INTRO = {
  title: ['Your whole business.', 'One living map.'],
  sub: 'Sales, people, projects and delivery. Connected, so nothing falls through the cracks.',
  primary: 'Request a walkthrough',
  proof: ['One login', 'Every handoff visible', 'Made for service businesses'],
};

export type MapNodeId = 'sales' | 'requirements' | 'projects' | 'tickets' | 'reports' | 'people' | 'assets';

export const MAP_NODES: { id: MapNodeId; label: string; tag: string; line: string }[] = [
  { id: 'sales', label: 'Sales', tag: 'New lead', line: 'Every lead logged, owned and followed up.' },
  { id: 'requirements', label: 'Requirements', tag: 'Client needs', line: 'What the client needs, captured once.' },
  { id: 'projects', label: 'Projects', tag: 'Project live', line: 'Delivery planned as projects and tasks.' },
  { id: 'tickets', label: 'Tickets', tag: 'Support and requests', line: 'Every request has an owner and a due time.' },
  { id: 'reports', label: 'Reports', tag: 'Delivered', line: 'Leaders see progress without a single chase.' },
  { id: 'people', label: 'People', tag: 'Attendance and leave', line: 'Attendance, leave and approvals in one place.' },
  { id: 'assets', label: 'Assets', tag: 'Laptops and kits', line: 'Laptops and kits tracked to the person.' },
];

// The headline is in DoneCarousel, because one word of it is in another colour.
export const FLOW = {
  eyebrow: 'Explore',
  body: 'Enquiries, requirements, projects, approvals, tasks, leave and analytics. Seven features, one place, each one marked done.',
  done: 'Done',
  picture: 'The seven features of Apex in a ring. One after another, each comes to the front and is marked Done.',
  // In the order they come to the front. Sample data.
  cards: [
    { name: 'Enquiry', line: 'Every enquiry captured, nothing missed.', status: 'New enquiry', outcome: 'Enquiry captured' },
    { name: 'Requirement', line: 'What the client needs, captured once.', status: 'Captured', outcome: 'Requirement signed off' },
    { name: 'Project', line: 'Planned, owned and on track.', status: 'On track', outcome: 'Project on track' },
    { name: 'Approval', line: 'One tap, not five messages.', status: 'Approved', outcome: 'Approval granted' },
    { name: 'Task', line: 'Every task has an owner and a due date.', status: 'Assigned', outcome: 'Task closed' },
    { name: 'Leave', line: 'Applied and approved in one place.', status: 'Approved', outcome: 'Leave approved' },
    { name: 'Analytics', line: 'Live dashboards, no chasing for numbers.', status: 'Report ready', outcome: 'Report delivered' },
  ],
} as const;

// The headline is in FollowOneDeal, because one word of it is in another colour.
export const DEAL = {
  eyebrow: 'Follow one deal',
  project: 'HDFC Training Creation',
  picture: 'An app window that follows one deal, HDFC Training Creation, from the first enquiry to requirement, project, ticket, review, approval, delivery and analytics.',
  steps: [
    { name: 'Enquiry', title: 'Client enquiry', line: 'HDFC calls about training. The lead is saved.', photo: 'enquiry', seconds: 4.6 },
    { name: 'Requirement', title: 'Requirement captured', line: 'What they need, written once.', photo: 'requirement', seconds: 4.2 },
    { name: 'Project', title: 'Project created', line: 'The requirement becomes a project.', photo: 'project', seconds: 4.2 },
    { name: 'Ticket', title: 'Ticket assigned', line: 'Pick the project, pick the person.', photo: 'ticket', seconds: 5.6 },
    { name: 'Review', title: 'Work in review', line: 'The finished work goes to a reviewer.', photo: 'review', seconds: 4 },
    { name: 'Approved', title: 'Reviewed and approved', line: 'One click, and everyone knows.', photo: 'approved', seconds: 4.4 },
    { name: 'Delivered', title: 'Project delivered', line: 'The training reaches the client.', photo: 'delivered', seconds: 4 },
    { name: 'Analytics', title: 'Analyse the work', line: 'See how it all went.', photo: 'analytics', seconds: 4.8 },
  ],
} as const;

export const ROLES_INTRO = { eyebrow: 'Select your role', title: "Who's running it?", action: 'Try a Demo' };
// `demo` is the Workspace demo that a role's card opens.
export const ROLES = [
  { key: 'founder', label: 'Founder', line: 'See the whole business without a single follow-up call.', screens: ['Leadership dashboard', 'Pipeline', 'Approvals'], demo: 'intelligence' },
  { key: 'sales', label: 'Sales', line: 'Every lead, requirement and trainer in one pipeline.', screens: ['Leads', 'Requirements and sourcing', 'Deals'], demo: 'business' },
  { key: 'hr', label: 'HR', line: 'Attendance, leave and approvals. Off the spreadsheet.', screens: ['Attendance', 'Leave', 'Employee directory'], demo: 'workforce' },
  { key: 'employee', label: 'Employee', line: 'Your work, your day, your leave. One place.', screens: ['My tasks', 'Workday', 'My leave'], demo: 'workforce' },
] as const;

export const DEMOS = {
  eyebrow: 'Workspace',
  title: "Don't take our word. Take the wheel.",
  note: 'Sample data. Tap, drag, play.',
};

export const CONTACT = {
  title: 'Let’s Get In Touch',
  submit: 'Request a walkthrough',
};
