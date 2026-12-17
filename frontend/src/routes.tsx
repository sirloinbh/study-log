import {
  BookA,
  BookOpen,
  CalendarCheck,
  Code,
  History as HistoryIcon,
  Milestone,
  ScrollText,
} from 'lucide-react';
import type { ReactNode } from 'react';

import type { NavItem } from './components/layout/app-shell';
import { CalendarIcon, DashboardIcon, DayLogIcon, SettingsIcon } from './lib/icons';
import {
  CodingProblems,
  Dashboard,
  Glossary,
  LevelPage,
  Retrospectives,
  Reviews,
  Schedules,
  SettingsPage,
  StudyHistoryPage,
  StudyLogPage,
  Textbooks,
} from './pages';

// Every page URL lives here (central docs/directory-rules.md). The study log is the start page.
export const pages = {
  logs: '/',
  history: '/history',
  schedules: '/schedules',
  reviews: '/reviews',
  textbooks: '/textbooks',
  glossary: '/glossary',
  coding: '/coding',
  retrospectives: '/retrospectives',
  dashboard: '/dashboard',
  level: '/level',
  settings: '/settings',
} as const;

export type AppRoute = {
  path: string;
  // The page heading, and the label of its main menu item.
  title: string;
  icon: NonNullable<NavItem['icon']>;
  // The page body, given the service date.
  element: (today: string) => ReactNode;
  // The page draws its own header, so it is not wrapped with the heading and server status (#533).
  ownHeader?: boolean;
};

// The one table behind both the routes and the main menu (LNB), in display order (central menu rule,
// sirloinbh/project-standards#1128): the day log, History, the app's other pages, Dashboard (with
// the Week and 12 weeks views), Level, Settings last.
export const routes: AppRoute[] = [
  {
    path: pages.logs,
    title: 'Study log',
    icon: DayLogIcon,
    element: (today) => <StudyLogPage today={today} />,
  },
  {
    path: pages.history,
    title: 'History',
    icon: HistoryIcon,
    element: (today) => <StudyHistoryPage today={today} />,
  },
  {
    path: pages.schedules,
    title: 'Schedules',
    icon: CalendarIcon,
    element: (today) => <Schedules today={today} />,
  },
  { path: pages.reviews, title: 'Reviews', icon: CalendarCheck, element: () => <Reviews /> },
  { path: pages.textbooks, title: 'Textbooks', icon: BookOpen, element: () => <Textbooks /> },
  {
    path: pages.glossary,
    title: 'Glossary',
    icon: BookA,
    element: (today) => <Glossary today={today} />,
  },
  {
    path: pages.coding,
    title: 'Algorithms',
    icon: Code,
    element: (today) => <CodingProblems today={today} />,
  },
  {
    path: pages.retrospectives,
    title: 'Retrospectives',
    icon: ScrollText,
    element: (today) => <Retrospectives today={today} />,
  },
  {
    path: pages.dashboard,
    title: 'Dashboard',
    icon: DashboardIcon,
    element: (today) => <Dashboard today={today} />,
  },
  {
    path: pages.level,
    title: 'Level',
    icon: Milestone,
    ownHeader: true,
    element: () => <LevelPage goal="Study and computer science" />,
  },
  { path: pages.settings, title: 'Settings', icon: SettingsIcon, element: () => <SettingsPage /> },
];
