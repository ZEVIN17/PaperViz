import React from 'react';
import { Icon } from './Icon';

interface LogoProps {
  className?: string;
  onClick?: () => void;
  size?: 'sm' | 'md';
}

export const Logo: React.FC<LogoProps> = ({ className = "", onClick, size = 'md' }) => {
  const isSmall = size === 'sm';
  
  return (
    <div 
      className={`flex items-center gap-3 select-none cursor-pointer group ${className}`} 
      onClick={onClick}
    >
      <div className={`
        relative flex items-center justify-center bg-primary text-white shadow-tactile 
        transition-all duration-300 group-hover:rotate-0 group-hover:scale-105
        ${isSmall ? 'w-8 h-8 rounded-md rotate-0' : 'w-10 h-10 rounded-lg rotate-3'}
      `}>
          <Icon name="auto_stories" className={isSmall ? "text-[20px]" : "text-[24px]"} />
          {/* Decorative element resembling paper edge for md size */}
          {!isSmall && <div className="absolute -right-0.5 top-1 bottom-1 w-[2px] bg-black/20 rounded-full"></div>}
      </div>
      <h1 className={`font-display font-bold tracking-tight text-primary transition-colors group-hover:text-primary-dark ${isSmall ? 'text-xl' : 'text-2xl'}`}>
        PaperViz
      </h1>
    </div>
  );
};