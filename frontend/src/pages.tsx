import { lazyPage } from './lazy-page';

// #580: each page is its own chunk. The app preloads the rest when the browser is idle.
export const StudyLogPage = lazyPage(() => import('./study-log-pages').then((m) => m.StudyLogPage));
export const StudyHistoryPage = lazyPage(() =>
  import('./study-log-pages').then((m) => m.StudyHistoryPage),
);
export const Schedules = lazyPage(() => import('./schedules').then((m) => m.SchedulesPage));
export const Reviews = lazyPage(() => import('./reviews').then((m) => m.Reviews));
export const Textbooks = lazyPage(() => import('./textbooks').then((m) => m.TextbooksPage));
export const CodingProblems = lazyPage(() =>
  import('./coding-problems').then((m) => m.CodingProblemsPage),
);
export const Glossary = lazyPage(() => import('./glossary-page').then((m) => m.Glossary));
export const Dashboard = lazyPage(() => import('./dashboard').then((m) => m.Dashboard));
export const Retrospectives = lazyPage(() =>
  import('./retrospectives').then((m) => m.RetrospectivesPage),
);
export const LevelPage = lazyPage(() => import('./level/level-page').then((m) => m.LevelPage));
export const SettingsPage = lazyPage(() => import('./settings-page').then((m) => m.SettingsPage));

const all = [
  StudyLogPage,
  StudyHistoryPage,
  Schedules,
  Reviews,
  Textbooks,
  Glossary,
  CodingProblems,
  Dashboard,
  Retrospectives,
  LevelPage,
  SettingsPage,
];

/** Loads every page chunk; a failure is ignored here because the page reports it when it is opened. */
export const preloadPages = () => Promise.allSettled(all.map((page) => page.preload()));
