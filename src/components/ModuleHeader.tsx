import type { ReactNode } from 'react';

interface ModuleHeaderProps {
  index: string;
  title: string;
  en: string;
  children?: ReactNode;
  className?: string;
}

export function ModuleHeader({ index, title, en, children, className = '' }: ModuleHeaderProps) {
  return (
    <div className={`module-head ${className}`}>
      <div className="module-title-wrap">
        <span className="module-index" aria-hidden="true">
          {index}
        </span>
        <div className="module-titles">
          <div className="module-title">{title}</div>
          <div className="module-en">{en}</div>
        </div>
      </div>
      {children}
    </div>
  );
}
