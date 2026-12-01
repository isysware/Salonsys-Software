import React from 'react';

interface ScissorLoaderProps {
  size?: 'sm' | 'md' | 'lg';
  className?: string;
}

export const ScissorLoader: React.FC<ScissorLoaderProps> = ({ size = 'md', className = '' }) => {
  const sizeClasses =
    size === 'sm'
      ? 'w-5 h-5 border-2'
      : size === 'lg'
      ? 'w-11 h-11 border-4'
      : 'w-8 h-8 border-[3.5px]';

  return (
    <div className={`flex items-center justify-center ${className}`}>
      <div
        className={`${sizeClasses} rounded-full border-[#F1DEE3] border-t-[#B82E69] animate-spin`}
        role="status"
        aria-label="Loading"
      />
    </div>
  );
};
