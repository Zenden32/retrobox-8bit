import React from 'react';
import { createPortal } from 'react-dom';

export const PAGE_SHELL_CLASS = 'w-full px-4 sm:px-8 lg:px-12 py-6 sm:py-10 ps5-page-enter';
export const PAGE_STACK_CLASS = 'space-y-6';
export const PAGE_TITLE_CLASS = 'text-3xl sm:text-5xl font-extrabold tracking-tight text-white';
export const PAGE_SUBTITLE_CLASS = 'text-sm text-white/60 mt-2';
export const SECTION_TITLE_CLASS = 'text-base sm:text-lg font-bold text-white';
export const SECTION_HINT_CLASS = 'text-xs sm:text-sm text-white/60';

interface PageHeaderProps {
  title: string;
  subtitle?: React.ReactNode;
  actions?: React.ReactNode;
}

export const PageHeader: React.FC<PageHeaderProps> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
    <div className="min-w-0">
      <h1 className={PAGE_TITLE_CLASS}>{title}</h1>
      {subtitle ? <p className={PAGE_SUBTITLE_CLASS}>{subtitle}</p> : null}
    </div>
    {actions ? <div className="shrink-0 self-start sm:self-end">{actions}</div> : null}
  </div>
);

export const ModalPortal: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  if (typeof document === 'undefined') return <>{children}</>;
  return createPortal(children, document.body);
};
