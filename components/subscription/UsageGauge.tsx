import React from 'react';
import { Icon } from '../Icon';

export interface UsageGaugeProps {
    title: string;
    percentage: number;
    usedText: string;
    totalText: string;
    isUnlimited?: boolean;
    colorScheme?: 'primary' | 'blue' | 'green' | 'purple';
    icon?: string;
    subtext?: string;
}

const colorMap = {
    primary: {
        strokeStart: '#f59e0b',
        strokeEnd: '#d97706',
        gradientId: 'gauge-grad-primary',
        text: 'text-amber-600',
        bg: 'bg-amber-50/30',
        border: 'border-amber-100',
    },
    blue: {
        strokeStart: '#3b82f6',
        strokeEnd: '#2563eb',
        gradientId: 'gauge-grad-blue',
        text: 'text-blue-600',
        bg: 'bg-blue-50/30',
        border: 'border-blue-100',
    },
    green: {
        strokeStart: '#10b981',
        strokeEnd: '#059669',
        gradientId: 'gauge-grad-green',
        text: 'text-emerald-600',
        bg: 'bg-emerald-50/30',
        border: 'border-emerald-100',
    },
    purple: {
        strokeStart: '#8b5cf6',
        strokeEnd: '#7c3aed',
        gradientId: 'gauge-grad-purple',
        text: 'text-violet-600',
        bg: 'bg-violet-50/30',
        border: 'border-violet-100',
    }
};

export const UsageGauge: React.FC<UsageGaugeProps> = ({
    title,
    percentage,
    usedText,
    totalText,
    isUnlimited = false,
    colorScheme = 'primary',
    icon,
    subtext
}) => {
    const safePercentage = isUnlimited ? 0 : Math.min(100, Math.max(0, percentage));
    const colors = colorMap[colorScheme];

    // Semi-circle SVG settings
    const radius = 80;
    const strokeWidth = 14;
    const circumference = Math.PI * radius;
    // For a semi-circle, the total dasharray is Math.PI * r.
    const strokeDashoffset = circumference - (safePercentage / 100) * circumference;

    return (
        <div className={`relative flex flex-col items-center p-6 rounded-2xl border ${colors.border} ${colors.bg} shadow-sm hover:shadow-md transition-shadow duration-300 w-full`}>
            {/* Header / Title */}
            <div className="flex items-center gap-2 mb-4 w-full justify-center">
                {icon && <Icon name={icon} className={`${colors.text} text-xl`} />}
                <h3 className="font-display font-bold text-gray-700 text-sm md:text-base tracking-wide uppercase">
                    {title}
                </h3>
            </div>

            {/* Gauge Wrapper */}
            <div className="relative w-48 h-28 flex justify-center overflow-hidden">
                {/* SVG Gauge */}
                <svg
                    viewBox="0 0 200 120"
                    className="w-full h-full transform translate-y-2"
                >
                    <defs>
                        <linearGradient id={colors.gradientId} x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor={colors.strokeStart} />
                            <stop offset="100%" stopColor={colors.strokeEnd} />
                        </linearGradient>
                    </defs>

                    {/* Background Arc */}
                    <path
                        d="M 20 100 A 80 80 0 0 1 180 100"
                        fill="none"
                        stroke="#e5e7eb" // gray-200
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                    />

                    {/* Foreground Arc */}
                    <path
                        d="M 20 100 A 80 80 0 0 1 180 100"
                        fill="none"
                        stroke={isUnlimited ? '#10b981' : `url(#${colors.gradientId})`}
                        strokeWidth={strokeWidth}
                        strokeLinecap="round"
                        strokeDasharray={circumference}
                        strokeDashoffset={isUnlimited ? 0 : strokeDashoffset}
                        className="transition-all duration-1000 ease-out"
                    />
                </svg>

                {/* Percentage Text below the concave arc */}
                <div className="absolute bottom-1 left-0 right-0 flex flex-col items-center justify-end">
                    <div className="flex items-baseline gap-1">
                        {isUnlimited ? (
                            <span className="text-3xl font-display font-bold text-emerald-500">∞</span>
                        ) : (
                            <>
                                <span className={`text-4xl font-display font-bold text-ink tracking-tight`}>
                                    {Math.round(safePercentage)}
                                </span>
                                <span className={`text-xl font-bold ${colors.text}`}>%</span>
                            </>
                        )}
                    </div>
                </div>
            </div>

            {/* Data summary */}
            <div className="mt-4 flex flex-col items-center">
                <div className="text-sm md:text-base font-medium text-gray-600 flex items-center gap-1.5 font-sans">
                    <span className="text-ink font-bold">{usedText}</span>
                    <span className="text-gray-400">/</span>
                    <span className="text-gray-500">{totalText}</span>
                </div>
                {subtext && (
                    <div className="mt-1.5 text-xs text-gray-400 font-sans px-2 py-0.5 bg-white/50 rounded border border-gray-100 text-center">
                        {subtext}
                    </div>
                )}
            </div>
        </div>
    );
};
