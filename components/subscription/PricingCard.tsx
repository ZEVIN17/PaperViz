import React from 'react';

export interface PricingFeature {
    text: string;
    subtext?: string;
}

export interface PricingCardProps {
    title: string;
    description: string;
    features: PricingFeature[];
    isPopular?: boolean;
    highlight?: boolean;
    highlightLabel?: string;
    compact?: boolean;
    buttonText: string;
    buttonAction?: () => void;
    buttonVariant?: 'primary' | 'outline' | 'disabled';
}

export const PricingCard: React.FC<PricingCardProps> = ({
    title,
    description,
    features,
    isPopular,
    highlight,
    highlightLabel,
    compact,
    buttonText,
    buttonAction,
    buttonVariant = 'primary'
}) => {
    const isHighlighted = isPopular || highlight;
    const label = highlightLabel || (isPopular ? 'Most Popular' : null);

    return (
        <div className={`relative w-full h-full bg-white rounded-3xl border ${isHighlighted ? 'border-primary shadow-[0_20px_50px_-12px_rgba(160,82,45,0.2)] md:scale-105 z-10' : 'border-primary/20 shadow-sm mt-0 md:mt-4'} p-2 flex flex-col transition-transform duration-300`}>
            {label && (
                <div className={`absolute ${compact ? '-top-3' : '-top-4'} left-1/2 -translate-x-1/2 bg-primary text-white ${compact ? 'px-3 py-0.5 text-[10px]' : 'px-4 py-1 flex items-center justify-center text-xs'} rounded-full font-bold tracking-widest uppercase shadow-md z-20 whitespace-nowrap`}>
                    {label}
                </div>
            )}

            <div className={`w-full h-full rounded-2xl border-2 border-dashed ${isHighlighted ? 'border-primary/20 bg-primary/[0.02]' : 'border-primary/10'} ${compact ? 'p-4 md:p-5' : 'p-6 md:p-8'} relative flex flex-col flex-1`}>
                {/* Background Decors */}
                {isHighlighted && (
                    <>
                        <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>
                        <div className="absolute -right-10 -top-10 w-32 h-32 bg-primary/5 rounded-full blur-2xl pointer-events-none"></div>
                    </>
                )}

                {/* Content */}
                <div className="relative z-10 flex flex-col items-center flex-1 w-full">
                    <h4 className={`font-display text-text-main ${compact ? 'mb-2 text-xl' : 'mb-3 text-2xl'} font-bold`}>{title}</h4>

                    <div className={`flex items-end justify-center gap-1 ${compact ? 'mb-4' : 'mb-6'}`}>
                        <span className={`font-display font-bold text-primary tracking-tight ${compact ? 'text-2xl' : 'text-4xl'}`}>Beta</span>
                        <span className={`text-text-main/50 font-display mb-1 ${compact ? 'text-xs' : 'text-sm'}`}>内测期</span>
                    </div>

                    <p className={`font-display text-text-main/70 text-center leading-relaxed ${compact ? 'mb-4 h-8 text-xs' : 'mb-8 h-10 text-sm'} flex items-center justify-center`}>
                        {description}
                    </p>

                    <div className={`w-full h-px bg-primary/10 ${compact ? 'mb-4' : 'mb-8'}`}></div>

                    {/* Features */}
                    <div className={`flex flex-col text-left w-full flex-1 ${compact ? 'gap-3 mb-4' : 'gap-5 mb-8'}`}>
                        {features.map((feature, idx) => (
                            <div key={idx} className="flex items-start gap-3 w-full">
                                <span className={`material-symbols-outlined text-primary mt-0.5 opacity-80 shrink-0 ${compact ? 'text-base' : 'text-xl'}`}>check_circle</span>
                                <div className="flex flex-col flex-1">
                                    <span className={`font-display text-text-main/80 font-medium ${compact ? 'text-xs' : 'text-sm'}`}>{feature.text}</span>
                                    {feature.subtext && (
                                        <span className={`font-display text-text-main/50 ${compact ? 'text-[10px]' : 'text-xs'} mt-0.5`}>{feature.subtext}</span>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>

                    {/* Action Button */}
                    <div className={`w-full mt-auto relative z-20 ${compact ? 'pt-2' : 'pt-4'}`}>
                        {buttonVariant === 'primary' && (
                            <button
                                onClick={buttonAction}
                                className={`w-full amber-resin-btn text-white font-bold tracking-wide rounded-xl flex items-center justify-center transition-all cursor-pointer ${compact ? 'py-2.5 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                        {buttonVariant === 'outline' && (
                            <button
                                onClick={buttonAction}
                                className={`w-full bg-white border border-primary/50 text-primary hover:bg-primary/5 hover:border-primary font-bold tracking-wide rounded-xl flex items-center justify-center transition-all cursor-pointer ${compact ? 'py-2.5 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                        {buttonVariant === 'disabled' && (
                            <button
                                disabled
                                className={`w-full bg-gray-100 text-gray-400 font-bold tracking-wide rounded-xl flex items-center justify-center cursor-not-allowed ${compact ? 'py-2.5 text-xs' : 'py-3 text-sm'}`}
                            >
                                {buttonText}
                            </button>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
