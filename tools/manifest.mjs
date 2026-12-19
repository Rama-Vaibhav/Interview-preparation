// Book structure. Paths are relative to the handbook root.
// A chapter's `src` is a list of sources assembled in order:
//   'chapters/x.md'            new material (first "# " line = chapter title; text after <!-- SOLUTIONS --> goes to Appendix A)
//   R('file.md', {keep})       reused material from reused/, transformed by build.mjs
// `keep(oldNum, headingText)` selects which "## " sections of a reused file to include.

export const R = (file, opts = {}) => ({ reuse: file, ...opts });

const num = (s) => s.split('.').map(Number);
const cmp = (a, b) => { const x = num(a), y = num(b); return x[0] - y[0] || x[1] - y[1]; };
const between = (from, to) => (n) => !!n && /^\d+\.\d+$/.test(n) && cmp(n, from) >= 0 && cmp(n, to) <= 0;

export const BOOK = {
  title: 'Complete Full Stack Development – Industry Readiness Handbook',
  shortTitle: 'Industry Readiness Handbook',
  front: [{ id: 'about', src: 'chapters/00-about.md' }],
  parts: [
    { label: 'Part 0', title: 'Orientation', chapters: [
      { src: ['chapters/01-company-and-stack.md'] },
      { src: ['chapters/02-assessment-and-skillset.md'] },
      { src: ['chapters/03-roadmap-and-timetable.md'] },
    ]},
    { label: 'Part A', title: 'Programming Foundations', chapters: [
      { title: 'JavaScript Core', src: [R('01c-javascript-core.md'), 'chapters/04s-javascript-core.md'] },
      { title: 'Asynchronous JavaScript, the Event Loop and the DOM', src: [R('01d-javascript-async-dom.md'), 'chapters/05s-async-dom.md'] },
      { src: ['chapters/06-typescript.md'] },
      { src: ['chapters/07-java-csharp-python.md'] },
      { title: 'Data Structures and Algorithms for Working Engineers', src: ['chapters/08a-dsa-intro.md', R('10-coding-dsa.md', { promoteH3: /^16\.\d+$/, dropH2: /^Part [AB] ·/ }), 'chapters/08s-dsa.md'] },
    ]},
    { label: 'Part B', title: 'Frontend Engineering', chapters: [
      { title: 'HTML5, Accessibility and the Rendering Pipeline', src: [R('01a-html.md'), 'chapters/09s-html.md'] },
      { title: 'CSS, Responsive Design and CSS Frameworks', src: [R('01b-css.md'), 'chapters/10s-css.md'] },
      { title: 'React Fundamentals and Hooks', src: [R('02a-react-fundamentals-hooks.md'), 'chapters/11s-react-fundamentals.md'] },
      { title: 'Advanced React and Frontend Architecture', src: [R('02b-react-advanced.md'), 'chapters/12s-react-advanced.md'] },
      { src: ['chapters/13-angular.md'] },
      { src: ['chapters/14-browser-engineering.md'] },
    ]},
    { label: 'Part C', title: 'Backend Engineering', chapters: [
      { title: 'Node.js Runtime and Internals', src: [R('03a-nodejs.md'), 'chapters/15s-nodejs.md'] },
      { title: 'Express.js and REST Backends', src: [R('03b-express.md'), 'chapters/16s-express.md'] },
      { src: ['chapters/17-nestjs.md'] },
      { src: ['chapters/18-spring-boot.md'] },
      { src: ['chapters/19-aspnet-core.md'] },
      { src: ['chapters/20-backend-architecture.md'] },
    ]},
    { label: 'Part D', title: 'Data and Databases', chapters: [
      { title: 'SQL and Relational Database Internals', src: [R('05a-sql.md'), 'chapters/21s-sql.md'] },
      { title: 'SQL Problem-Solving Workbook', src: [R('05b-sql-problems.md'), 'chapters/22s-sql-workbook.md'] },
      { title: 'MongoDB, Redis and Caching', src: [R('05c-nosql-mongodb.md'), 'chapters/23s-redis-caching.md'] },
      { src: ['chapters/24-database-engineering.md'] },
    ]},
    { label: 'Part E', title: 'APIs, Security Protocols and Integration', chapters: [
      { title: 'HTTP, REST and API Design', src: [R('04-http-rest-networking.md'), 'chapters/25s-api-design.md'] },
      { title: 'Authentication and Authorization', src: [R('06-auth-security.md'), 'chapters/26s-auth.md'] },
      { src: ['chapters/27-api-testing-integration.md'] },
    ]},
    { label: 'Part F', title: 'Engineering Practices', chapters: [
      { title: 'Git and Team Workflows', src: [R('08-git-devops-deployment.md', { keep: between('14.1', '14.6'), dropPre: true }), 'chapters/28s-git.md'] },
      { src: ['chapters/29-testing.md'] },
      { src: ['chapters/30-debugging-quality.md'] },
      { src: ['chapters/31-requirements-domain.md'] },
    ]},
    { label: 'Part G', title: 'DevOps, Cloud and Production', chapters: [
      { src: ['chapters/32-linux.md'] },
      { title: 'Docker and Containers', src: [R('08-git-devops-deployment.md', { keep: between('14.7', '14.9'), dropPre: true }), 'chapters/33s-docker.md'] },
      { src: ['chapters/34-kubernetes.md'] },
      { title: 'CI/CD Pipelines', src: [R('08-git-devops-deployment.md', { keep: between('14.10', '14.10'), dropPre: true }), 'chapters/35s-cicd.md'] },
      { title: 'Cloud Platforms and Deployment', src: [R('08-git-devops-deployment.md', { keep: (n, t) => between('14.11', '14.14')(n) || /Quick Revision/.test(t), dropPre: true }), 'chapters/36s-cloud.md'] },
      { src: ['chapters/37-production-observability.md'] },
    ]},
    { label: 'Part H', title: 'Security Engineering', chapters: [
      { src: ['chapters/38-application-security.md'] },
    ]},
    { label: 'Part I', title: 'Design, Concurrency and Scale', chapters: [
      { src: ['chapters/39-ood-patterns.md'] },
      { src: ['chapters/40-concurrency.md'] },
      { src: ['chapters/41-messaging.md'] },
      { title: 'High-Level System Design', src: [R('09-system-design.md'), 'chapters/42s-system-design.md'] },
      { src: ['chapters/43-distributed-systems.md'] },
      { title: 'Case Study: Full Stack E-Commerce Architecture', src: [R('07-fullstack-ecommerce-architecture.md'), 'chapters/44s-ecommerce.md'] },
    ]},
    { label: 'Part J', title: 'Enterprise and Industrial Software', chapters: [
      { src: ['chapters/45-enterprise-manufacturing.md'] },
      { src: ['chapters/46-enterprise-patterns.md'] },
    ]},
    { label: 'Part K', title: 'AI Integration', chapters: [
      { src: ['chapters/47-ai-integration.md'] },
    ]},
    { label: 'Part L', title: 'Projects', chapters: [
      { src: ['chapters/48-project-employee.md'] },
      { src: ['chapters/49-project-inventory.md'] },
      { src: ['chapters/50-project-workflow.md'] },
      { src: ['chapters/51-project-production-dashboard.md'] },
      { src: ['chapters/52-project-capstone.md'] },
    ]},
    { label: 'Part M', title: 'Professional Practice', chapters: [
      { src: ['chapters/53-professional-workflow.md'] },
      { src: ['chapters/54-stack-adaptation.md'] },
    ]},
  ],
  appendices: [
    { letter: 'A', title: 'Solutions to Exercises', solutions: true, src: ['chapters/A-solutions-intro.md'] },
    { letter: 'B', title: 'Self-Assessment Question Bank', src: [R('12a-question-bank-frontend.md'), R('12b-question-bank-backend.md'), R('12c-question-bank-security-devops-sd.md')] },
    { letter: 'C', title: 'Mock Technical Discussions', src: [R('13-mock-interview.md', { keep: (n, t) => !/^F ·/.test(t) })] },
    { letter: 'D', title: 'Rapid Revision Sheet', src: [R('14-rapid-revision-sheet.md', { keep: (n, t) => !/^(0\.|12\.)/.test(t) })] },
    { letter: 'E', title: 'Learning Tracker and Checklists', src: ['chapters/E-tracker-checklists.md'] },
  ],
};

// Old module file codes and old section majors -> chapter numbers (for cross-reference rewriting).
export const FILE_TO_CHAPTER = { '01a': 9, '01b': 10, '01c': 4, '01d': 5, '02a': 11, '02b': 12, '03a': 15, '03b': 16, '04': 25, '05a': 21, '05b': 22, '05c': 23, '06': 26, '07': 44, '08': 36, '09': 42, '10': 8 };
export const MAJOR_TO_CHAPTER = { 1: 9, 2: 10, 3: 4, 4: 5, 5: 11, 6: 12, 7: 15, 8: 16, 9: 25, 10: 21, 11: 23, 12: 26, 13: 44, 14: 36, 15: 42, 16: 8 };
export const SECTION_ALIASES = { D1: '15.2', D2: '15.3', D3: '15.4', D4: '15.5', D5: '15.6' };
