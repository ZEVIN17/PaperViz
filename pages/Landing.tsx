import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';

const Landing: React.FC = () => {
  const navigate = useNavigate();

  // --- Carousel State & Logic ---
  // Using a tuple [page, direction] to track slide index and animation direction
  const [[page, direction], setPage] = useState([0, 0]);
  const [isPaused, setIsPaused] = useState(false);

  const slides = [
    {
      id: 0,
      title: "全文翻译",
      description: "一键将论文翻译为中文，保留公式与排版；与原文左右分屏对照阅读，让理解更高效。",
      icon: "translate",
      visual: "bilingual"
    },
    {
      id: 1,
      title: "研读助手",
      description: "多轮对话式解读，长难句、公式、术语逐一拆解；对话卡片采用白玉质感设计，随问随答，让深度理解零门槛。",
      icon: "psychology",
      visual: "assistant"
    },
    {
      id: 2,
      title: "全景书桌",
      description: "上层课题以皮革活页夹归档，下层文献如精装书陈列；朱砂红书签绳标记阅读进度，让文献管理兼具仪式感与检索效率。",
      icon: "table_restaurant",
      visual: "desk"
    },
    {
      id: 3,
      title: "灵感便笺",
      description: "在原文基础上随意书写，支持高光、格式调整；卷角便签质感 + 手写体点缀，让笔记记录既有温度又高效。",
      icon: "edit_note",
      visual: "notes"
    }
  ];

  // Calculate safe index
  const slideIndex = ((page % slides.length) + slides.length) % slides.length;

  // Pagination function
  const paginate = (newDirection: number) => {
    setPage([page + newDirection, newDirection]);
  };

  // Auto-play timer
  useEffect(() => {
    if (isPaused) return;
    const timer = setInterval(() => {
      paginate(1);
    }, 4000); // 4 seconds display time
    return () => clearInterval(timer);
  }, [isPaused, page]);

  // Framer Motion Variants
  const variants = {
    enter: (direction: number) => ({
      x: direction > 0 ? 60 : -60,
      opacity: 0,
    }),
    center: {
      zIndex: 1,
      x: 0,
      opacity: 1,
    },
    exit: (direction: number) => ({
      zIndex: 0,
      x: direction < 0 ? 60 : -60,
      opacity: 0,
    }),
  };

  const swipeConfidenceThreshold = 10000;
  const swipePower = (offset: number, velocity: number) => {
    return Math.abs(offset) * velocity;
  };
  
  const scrollToSection = (id: string) => {
    const element = document.getElementById(id);
    if (element) {
      element.scrollIntoView({ behavior: 'smooth' });
    }
  };

  // Background fragments configuration
  const fragments = [
    // --- Calculus & Math ---
    { type: 'text', content: '∫', style: { top: '5%', left: '3%', fontSize: '160px', rotate: '-15deg', opacity: 0.08 } },
    { type: 'text', content: '∑', style: { top: '18%', right: '12%', fontSize: '120px', rotate: '10deg', opacity: 0.09 } },
    { type: 'text', content: '∂', style: { bottom: '12%', left: '6%', fontSize: '140px', rotate: '-5deg', opacity: 0.06 } },
    { type: 'text', content: '∫', style: { top: '45%', right: '35%', fontSize: '50px', rotate: '45deg', opacity: 0.07 } },
    { type: 'text', content: '∞', style: { bottom: '40%', left: '15%', fontSize: '90px', rotate: '-20deg', opacity: 0.06 } },
    { type: 'text', content: '≈', style: { top: '10%', left: '50%', fontSize: '70px', rotate: '15deg', opacity: 0.05 } },
    // --- Science ---
    { type: 'svg', content: (<svg viewBox="0 0 100 115" fill="none" stroke="currentColor" strokeWidth="2.5" className="w-full h-full"><path d="M50 5 L93.3 30 V80 L50 105 L6.7 80 V30 Z" /><circle cx="50" cy="55" r="25" strokeWidth="1.5" /></svg>), style: { top: '15%', left: '25%', width: '110px', height: '126px', rotate: '25deg', opacity: 0.06 } },
    { type: 'svg', content: (<svg viewBox="0 0 100 115" fill="none" stroke="currentColor" strokeWidth="3" className="w-full h-full"><path d="M50 5 L93.3 30 V80 L50 105 L6.7 80 V30 Z" /><circle cx="50" cy="55" r="25" strokeWidth="2" /></svg>), style: { bottom: '25%', right: '8%', width: '70px', height: '80px', rotate: '-15deg', opacity: 0.07 } },
    { type: 'svg', content: (<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="2" className="w-full h-full"><path d="M10 90 Q 30 70, 50 50 T 90 10" strokeDasharray="4,3" /><path d="M10 10 L 50 50 L 90 90" /><path d="M50 50 L 90 50" strokeDasharray="2,2" /><circle cx="50" cy="50" r="3" fill="currentColor" /></svg>), style: { top: '30%', right: '25%', width: '150px', height: '150px', rotate: '10deg', opacity: 0.05 } },
    // --- Arts ---
    { type: 'text', content: 'α', style: { top: '35%', left: '8%', fontSize: '100px', rotate: '-25deg', opacity: 0.09 } },
    { type: 'text', content: 'Ω', style: { top: '8%', right: '40%', fontSize: '110px', rotate: '15deg', opacity: 0.08 } },
    { type: 'text', content: 'π', style: { bottom: '5%', right: '25%', fontSize: '130px', rotate: '-10deg', opacity: 0.06 } },
    { type: 'text', content: '𝄞', style: { top: '60%', right: '5%', fontSize: '140px', rotate: '-10deg', opacity: 0.07 } },
    // --- Sketches ---
    { type: 'svg', content: (<svg viewBox="0 0 200 120" fill="none" stroke="currentColor" strokeWidth="1" className="w-full h-full"><path d="M20 100 C 20 20, 180 20, 180 100" strokeDasharray="8,4" /><path d="M10 100 L 190 100" /><path d="M100 20 L 100 100" strokeOpacity="0.5" /><circle cx="100" cy="60" r="30" strokeOpacity="0.4" /></svg>), style: { top: '55%', left: '-5%', width: '220px', height: '130px', rotate: '90deg', opacity: 0.05 } },
    { type: 'svg', content: (<svg viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="1" className="w-full h-full"><circle cx="50" cy="50" r="45" /><rect x="18" y="18" width="64" height="64" strokeOpacity="0.6" /><line x1="50" y1="5" x2="50" y2="95" strokeOpacity="0.3" /><line x1="5" y1="50" x2="95" y2="50" strokeOpacity="0.3" /></svg>), style: { bottom: '20%', right: '45%', width: '160px', height: '160px', rotate: '12deg', opacity: 0.06 } },
  ];

  const renderVisual = (visualType: string) => {
    switch (visualType) {
      case 'bilingual':
        return (
          <div className="w-full h-full flex items-center justify-center p-8">
            <div className="w-full h-full bg-white border border-gray-200 shadow-sm rounded-lg flex overflow-hidden">
               {/* Left (Original) */}
               <div className="w-1/2 p-4 border-r border-gray-100 space-y-3">
                   <div className="w-full h-2 bg-gray-200 rounded"></div>
                   <div className="w-5/6 h-2 bg-gray-200 rounded"></div>
                   <div className="w-4/5 h-2 bg-gray-200 rounded"></div>
                   <div className="w-full h-2 bg-gray-200 rounded"></div>
                   <div className="w-3/4 h-2 bg-gray-200 rounded"></div>
               </div>
               {/* Right (Translated) - Highlighted */}
               <div className="w-1/2 p-4 space-y-3 bg-primary/5">
                   <div className="w-full h-2 bg-primary/20 rounded"></div>
                   <div className="w-5/6 h-2 bg-primary/20 rounded"></div>
                   <div className="w-4/5 h-2 bg-primary/20 rounded"></div>
                   <div className="w-full h-2 bg-primary/20 rounded"></div>
                   <div className="w-3/4 h-2 bg-primary/20 rounded"></div>
               </div>
            </div>
          </div>
        );
      case 'assistant':
        return (
          <div className="w-full h-full flex flex-col items-center justify-center p-8 space-y-4">
             {/* User Bubble */}
             <div className="self-end w-2/3 bg-white border border-gray-200 rounded-2xl rounded-tr-sm p-3 shadow-sm">
                 <div className="w-full h-2 bg-gray-200 rounded mb-2"></div>
                 <div className="w-1/2 h-2 bg-gray-200 rounded"></div>
             </div>
             {/* AI Bubble */}
             <div className="self-start w-3/4 bg-white border border-primary/20 rounded-2xl rounded-tl-sm p-4 shadow-md relative">
                 <div className="absolute -top-3 -left-3 w-8 h-8 rounded-full bg-white border border-primary/20 flex items-center justify-center text-primary shadow-sm">
                    <span className="material-symbols-outlined text-sm">psychology</span>
                 </div>
                 <div className="w-full h-2 bg-primary/10 rounded mb-2"></div>
                 <div className="w-5/6 h-2 bg-primary/10 rounded mb-2"></div>
                 <div className="w-4/5 h-2 bg-primary/10 rounded"></div>
             </div>
          </div>
        );
      case 'desk':
         return (
           <div className="w-full h-full flex flex-col p-6 gap-4">
              <div className="flex gap-2 items-center mb-1">
                 <div className="w-20 h-6 bg-primary/20 rounded-t-md border-b-2 border-primary/40"></div>
                 <div className="w-20 h-6 bg-gray-200 rounded-t-md opacity-50"></div>
              </div>
              <div className="flex-1 grid grid-cols-3 gap-3">
                  <div className="bg-white border border-gray-200 rounded shadow-sm relative overflow-hidden">
                      <div className="absolute top-0 right-2 w-2 h-8 bg-accent shadow-sm"></div>
                  </div>
                  <div className="bg-white border border-gray-200 rounded shadow-sm"></div>
                  <div className="bg-white border border-gray-200 rounded shadow-sm"></div>
                  <div className="bg-white border border-gray-200 rounded shadow-sm"></div>
                  <div className="bg-white border border-gray-200 rounded shadow-sm"></div>
                  <div className="bg-white border border-dashed border-gray-300 rounded flex items-center justify-center text-gray-300">
                      <span className="material-symbols-outlined">add</span>
                  </div>
              </div>
           </div>
         );
      case 'notes':
         return (
           <div className="w-full h-full p-8 flex items-center justify-center">
              <div className="w-3/4 aspect-[3/4] bg-[#fffdf5] border border-gray-200 shadow-md rounded-sm rotate-3 relative p-4">
                 {/* Tape */}
                 <div className="absolute -top-3 left-1/2 -translate-x-1/2 w-16 h-6 bg-yellow-100/50 rotate-1 shadow-sm backdrop-blur-[1px]"></div>
                 {/* Text */}
                 <div className="space-y-4 font-handwriting">
                     <div className="w-full h-1.5 bg-gray-200 rounded-full"></div>
                     <div className="w-full h-1.5 bg-gray-200 rounded-full"></div>
                     <div className="w-2/3 h-1.5 bg-accent/30 rounded-full"></div> 
                     <div className="w-full h-1.5 bg-gray-200 rounded-full"></div>
                     {/* Handwriting annotation */}
                     <div className="absolute bottom-8 right-4 text-primary font-wenkai text-xs rotate-[-5deg]">
                         Note: Key Concept!
                     </div>
                 </div>
              </div>
           </div>
         );
      default:
        return null;
    }
  };

  return (
    <div className="bg-background-light dark:bg-background-dark text-text-main font-display antialiased min-h-screen flex flex-col relative overflow-x-hidden selection:bg-primary/20">
      <style>{`
        @keyframes float-watermark {
          0%, 100% { 
            transform: translateY(0px);
          }
          50% { 
            transform: translateY(-50px);
          }
        }
        .animate-watermark {
          animation: float-watermark 10s ease-in-out infinite;
          will-change: transform;
        }
      `}</style>

      <div className="fixed inset-0 pointer-events-none z-0 bg-paper-noise opacity-60 mix-blend-multiply"></div>
      
      {/* Decorative Floating Symbols (Debris Layer) */}
      <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none select-none">
        {fragments.map((item, index) => (
          <div 
            key={index}
            className="absolute"
            style={{
              top: item.style.top,
              left: item.style.left,
              right: item.style.right,
              bottom: item.style.bottom,
              transform: `rotate(${item.style.rotate})`, 
              width: item.style.width || 'auto',
              height: item.style.height || 'auto',
            }}
          >
             <div 
               className="text-primary font-serif-bold animate-watermark flex items-center justify-center"
               style={{
                 opacity: item.style.opacity, 
                 fontSize: item.style.fontSize,
                 width: '100%',
                 height: '100%',
                 animationDelay: `${index * 0.7}s`,
                 filter: 'contrast(120%) brightness(95%)' 
               }}
             >
                {item.content}
             </div>
          </div>
        ))}
        {/* Additional noise overlay */}
        <div className="absolute inset-0 bg-paper-noise opacity-20 mix-blend-overlay"></div>
      </div>

      <header className="sticky top-0 z-50 w-full glass-nav border-b border-primary/10">
        <div className="max-w-[1200px] mx-auto px-6 h-16 flex items-center justify-between">
          <div className="flex items-center gap-2 text-text-main group cursor-pointer" onClick={() => navigate('/')}>
            <div className="w-8 h-8 text-primary flex items-center justify-center">
              <span className="material-symbols-outlined text-3xl">menu_book</span>
            </div>
            <h2 className="text-text-main text-xl font-display font-bold tracking-tight">PaperViz</h2>
          </div>
          <div className="hidden md:flex items-center gap-12 font-sans">
            <button onClick={() => scrollToSection('features')} className="text-text-main/80 hover:text-primary text-base font-medium transition-colors">产品特色</button>
            <button onClick={() => scrollToSection('pricing')} className="text-text-main/80 hover:text-primary text-base font-medium transition-colors">订阅方案</button>
            <button onClick={() => scrollToSection('about')} className="text-text-main/80 hover:text-primary text-base font-medium transition-colors">关于我们</button>
          </div>
          <div className="flex items-center gap-4 font-sans">
            <button onClick={() => navigate('/login')} className="hidden sm:block text-primary hover:text-primary-dark text-sm font-bold tracking-wide uppercase px-3 py-2">
              登录
            </button>
            <button onClick={() => navigate('/register')} className="amber-resin-btn text-white text-sm font-bold tracking-wide px-6 py-2 rounded-full flex items-center gap-2">
              <span>注册</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-grow z-10 flex flex-col items-center w-full">
        {/* Updated Hero Section for better first-view experience */}
        <section className="w-full max-w-[1200px] px-6 min-h-[85vh] flex flex-col items-center justify-center text-center py-12 relative">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-primary/5 border border-primary/20 text-primary text-xs font-bold uppercase tracking-wider mb-6 animate-fade-in-up font-sans">
            <span className="w-2 h-2 rounded-full bg-primary animate-pulse"></span>
            Since 2026
          </div>
          <h1 className="font-display text-text-main text-5xl md:text-7xl lg:text-8xl font-black leading-[0.95] tracking-tight mb-8 drop-shadow-sm">
            PaperViz
          </h1>
          <h2 className="font-display text-primary text-2xl md:text-3xl lg:text-4xl italic font-normal leading-tight mb-10 max-w-2xl opacity-90">
            Touch the knowledge. Visualize the unseen.
          </h2>
          <div className="flex flex-col sm:flex-row gap-10 items-center justify-center w-full max-w-md mx-auto font-sans">
            <button onClick={() => navigate('/login')} className="amber-resin-btn w-full sm:w-auto h-14 px-8 rounded-full text-white text-base font-bold tracking-wide flex items-center justify-center">
              <span>开始阅读</span>
            </button>
            <button onClick={() => scrollToSection('features')} className="frosted-caramel-btn w-full sm:w-auto h-14 px-8 rounded-full text-primary-dark text-base font-bold tracking-wide flex items-center justify-center">
              <span>观看演示</span>
            </button>
          </div>

          {/* Added Scroll Indicator */}
          <div 
            onClick={() => scrollToSection('features')}
            className="absolute bottom-2 left-1/2 -translate-x-1/2 flex flex-col items-center gap-1 cursor-pointer group"
          >
             <span className="font-wenkai text-primary text-sm tracking-widest opacity-80 group-hover:opacity-100 transition-opacity">了解更多</span>
             <span className="material-symbols-outlined text-primary text-2xl animate-bounce">keyboard_arrow_down</span>
          </div>
        </section>

        {/* Increased vertical spacing here as requested */}
        <div className="w-full max-w-[200px] h-px bg-primary/20 mb-24 relative">
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-primary/40 rotate-45"></div>
        </div>

        <section className="w-full max-w-[1200px] px-6 pb-24 scroll-mt-20" id="features">
          <div className="text-center mb-16">
            <h3 className="font-display text-3xl md:text-4xl text-text-main mb-4">论文阅读的最后一块拼图</h3>
            <p className="font-display text-xl text-primary font-bold italic">专为灵感迸发设计的论文阅读工具</p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="group relative bg-gradient-to-b from-white to-[#fff9f5] backdrop-blur-sm border-t-[3px] border-t-primary border-x border-b border-primary/10 rounded-lg p-8 flex flex-col gap-4 shadow-[0_2px_15px_-3px_rgba(160,82,45,0.05)] hover:shadow-[0_8px_30px_-6px_rgba(160,82,45,0.1)] transition-all duration-300 overflow-hidden">
              {/* Inner dashed line for texture */}
              <div className="absolute inset-2 border border-dashed border-primary/10 rounded-md pointer-events-none"></div>

              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-16 h-1 bg-primary/20 rounded-b-sm"></div>
              <div className="w-14 h-14 rounded-full bg-primary/5 flex items-center justify-center border border-primary/10 mb-2 group-hover:bg-primary/10 transition-colors z-10">
                <span className="material-symbols-outlined text-primary text-3xl hand-drawn-icon">hub</span>
              </div>
              <div className="z-10">
                <h3 className="font-display text-xl text-text-main font-bold mb-2">平静阅读・纸质般安全感</h3>
                <p className="font-display text-text-main/70 text-lg leading-relaxed">
                  原文永远静立暖米宣纸般的底色之上，如实体书页一般给你带来沉浸式阅读的平静力量，消解科研焦虑。
                </p>
              </div>
            </div>
            
            <div className="group relative bg-gradient-to-b from-white to-[#fff9f5] backdrop-blur-sm border-t-[3px] border-t-primary border-x border-b border-primary/10 rounded-lg p-8 flex flex-col gap-4 shadow-[0_2px_15px_-3px_rgba(160,82,45,0.05)] hover:shadow-[0_8px_30px_-6px_rgba(160,82,45,0.1)] transition-all duration-300 overflow-hidden">
               {/* Inner dashed line for texture */}
              <div className="absolute inset-2 border border-dashed border-primary/10 rounded-md pointer-events-none"></div>

              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-16 h-1 bg-primary/20 rounded-b-sm"></div>
              <div className="w-14 h-14 rounded-full bg-primary/5 flex items-center justify-center border border-primary/10 mb-2 group-hover:bg-primary/10 transition-colors z-10">
                <span className="material-symbols-outlined text-primary text-3xl hand-drawn-icon">folder_open</span>
              </div>
              <div className="z-10">
                <h3 className="font-display text-xl text-text-main font-bold mb-2">认知降噪・复杂内容可视化</h3>
                <p className="font-display text-text-main/70 text-lg leading-relaxed">
                  全文翻译为中文、公式拆解可迁移，更有高效 AI 伴读，用轻量化交互降低理解门槛，让理科公式、文科长文都变得清晰易懂。
                </p>
              </div>
            </div>

            <div className="group relative bg-gradient-to-b from-white to-[#fff9f5] backdrop-blur-sm border-t-[3px] border-t-primary border-x border-b border-primary/10 rounded-lg p-8 flex flex-col gap-4 shadow-[0_2px_15px_-3px_rgba(160,82,45,0.05)] hover:shadow-[0_8px_30px_-6px_rgba(160,82,45,0.1)] transition-all duration-300 overflow-hidden">
              {/* Inner dashed line for texture */}
              <div className="absolute inset-2 border border-dashed border-primary/10 rounded-md pointer-events-none"></div>

              <div className="absolute top-0 left-1/2 -translate-x-1/2 w-16 h-1 bg-primary/20 rounded-b-sm"></div>
              <div className="w-14 h-14 rounded-full bg-primary/5 flex items-center justify-center border border-primary/10 mb-2 group-hover:bg-primary/10 transition-colors z-10">
                <span className="material-symbols-outlined text-primary text-3xl hand-drawn-icon">visibility</span>
              </div>
              <div className="z-10">
                <h3 className="font-display text-xl text-text-main font-bold mb-2">成果导向・一键解锁汇报自由</h3>
                <p className="font-display text-text-main/70 text-lg leading-relaxed">
                  不止于读，更能直接生成组会 PPT、实验流程图等可视化内容，从文献输入到汇报输出无缝衔接，新手不怕组会，老手高效产出。
                </p>
              </div>
            </div>
          </div>

          {/* --- CAROUSEL SECTION START --- */}
          <div className="mt-24 relative w-full group/slider">
            <div className="flex flex-col items-center">
              <h3 className="font-display text-3xl text-text-main mb-12 opacity-90">效果展示</h3>
              
              {/* Carousel Container */}
              <div 
                className="w-full max-w-6xl mx-auto h-[480px] relative" 
                onMouseEnter={() => setIsPaused(true)}
                onMouseLeave={() => setIsPaused(false)}
              >
                <AnimatePresence initial={false} custom={direction} mode="wait">
                  <motion.div
                    key={page}
                    custom={direction}
                    variants={variants}
                    initial="enter"
                    animate="center"
                    exit="exit"
                    transition={{
                      x: { type: "spring", stiffness: 300, damping: 30, duration: 0.75 },
                      opacity: { duration: 0.5 }
                    }}
                    drag="x"
                    dragConstraints={{ left: 0, right: 0 }}
                    dragElastic={0.2}
                    onDragEnd={(e, { offset, velocity }) => {
                      const swipe = swipePower(offset.x, velocity.x);
                      if (swipe < -swipeConfidenceThreshold) {
                        paginate(1);
                      } else if (swipe > swipeConfidenceThreshold) {
                        paginate(-1);
                      }
                    }}
                    className="absolute inset-0 w-full h-full cursor-grab active:cursor-grabbing"
                  >
                    <div className="w-full h-full border-2 border-primary/10 rounded-[2rem] bg-[#fffbf5] backdrop-blur-sm p-4 md:p-8 flex flex-col md:flex-row items-center gap-8 md:gap-12 shadow-sm relative overflow-hidden">
                        {/* Decorative corners for frame effect */}
                        <div className="absolute top-0 left-0 w-16 h-16 border-t-4 border-l-4 border-primary/20 rounded-tl-2xl"></div>
                        <div className="absolute bottom-0 right-0 w-16 h-16 border-b-4 border-r-4 border-primary/20 rounded-br-2xl"></div>

                        {/* LEFT: VISUAL PLACEHOLDER (55%) */}
                        <div className="w-full md:w-[55%] h-full relative rounded-2xl overflow-hidden bg-[#fffaf0] border border-[#a0522d]/20 shadow-inner flex items-center justify-center">
                             {/* Reusing existing visual logic */}
                             {renderVisual(slides[slideIndex].visual)}
                        </div>

                        {/* RIGHT: TEXT CONTENT (45%) */}
                        <div className="w-full md:w-[45%] flex flex-col items-start justify-center text-left space-y-6 pr-4 relative z-10">
                          <h4 className="font-serif text-3xl text-[#2C2C2E] font-bold mb-4">
                            {slides[slideIndex].title}
                          </h4>
                          {/* UPDATED: Changed from font-sans to font-display for body copy protagonist */}
                          <p className="font-display text-lg text-[#a0522d]/80 leading-relaxed">
                            {slides[slideIndex].description}
                          </p>
                        </div>
                    </div>
                  </motion.div>
                </AnimatePresence>
                
                {/* Bottom Indicators */}
                <div className="absolute -bottom-16 left-1/2 -translate-x-1/2 flex gap-3 z-20">
                  {slides.map((_, idx) => (
                    <button
                      key={idx}
                      onClick={() => {
                          const newDirection = idx > slideIndex ? 1 : -1;
                          setPage([page + (idx - slideIndex), newDirection]);
                      }}
                      className={`h-1.5 rounded-full transition-all duration-300 ease-out ${
                        slideIndex === idx 
                          ? 'w-8 bg-primary' 
                          : 'w-2 bg-primary/20 hover:bg-primary/40'
                      }`}
                    />
                  ))}
                </div>
              </div>

            </div>
          </div>
          {/* --- CAROUSEL SECTION END --- */}
        </section>

        <div className="w-full max-w-[200px] h-px bg-primary/20 mb-16 relative">
          <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-2 h-2 bg-primary/40 rotate-45"></div>
        </div>

        <section className="w-full max-w-[1200px] px-6 pb-24 scroll-mt-20" id="pricing">
          <div className="text-center mb-16">
            <h3 className="font-display text-3xl md:text-4xl text-text-main mb-4">选择你的阅读方案</h3>
            {/* UPDATED: Changed to polite '您' and applied WenKai font for emotional resonance */}
            <p className="font-wenkai text-xl text-primary">感谢您的每一次订阅，让我们共创PaperViz</p>
          </div>
          
          {/* Single Display Window - Limited Time Free */}
          <div className="relative w-full max-w-4xl mx-auto">
            <div className="bg-white rounded-3xl border border-primary/20 p-2 shadow-[0_20px_50px_-12px_rgba(160,82,45,0.15)] relative overflow-hidden group">
              {/* Outer border decoration wrapper */}
              <div className="w-full h-full rounded-2xl border-2 border-dashed border-primary/10 p-6 md:p-14 relative overflow-hidden">
                
                {/* Decorative Background Elements */}
                <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-transparent via-primary/40 to-transparent"></div>
                <div className="absolute -right-20 -top-20 w-64 h-64 bg-primary/5 rounded-full blur-3xl"></div>
                <div className="absolute -left-20 -bottom-20 w-64 h-64 bg-accent/5 rounded-full blur-3xl"></div>

                {/* Content */}
                <div className="relative z-10 flex flex-col items-center">
                    
                    {/* Badge */}
                    <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-full bg-[#f2ede6] text-primary border border-primary/20 text-xs font-bold tracking-widest uppercase mb-6 shadow-sm font-sans">
                        <span className="w-2 h-2 rounded-full bg-accent animate-pulse"></span>
                        Beta Access
                    </div>

                    {/* Main Title & Price */}
                    <h4 className="font-display text-4xl md:text-5xl text-text-main mb-6">Scholar Pro</h4>
                    <div className="flex items-baseline gap-4 mb-8">
                        <div className="relative">
                            <span className="text-3xl text-text-main/30 font-display line-through decoration-accent/60 decoration-2 font-bold tracking-tight">$9.9</span>
                            <span className="text-xl text-text-main/30 font-display line-through decoration-accent/60 decoration-2 font-bold">/mo</span>
                        </div>
                        <span className="text-7xl md:text-8xl font-display font-bold text-primary tracking-tight">Free</span>
                    </div>
                    
                    <p className="font-display text-xl text-text-main/70 max-w-xl mx-auto leading-relaxed mb-16">
                      Experiencing the future of research shouldn't have barriers. <br/>
                      <span className="text-primary font-bold">Limited time offer</span> for early adopters.
                    </p>

                    {/* Features Grid - Updated Background */}
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-x-12 gap-y-6 text-left mb-16 w-full max-w-2xl bg-[#fff9f5] p-10 rounded-2xl border border-primary/10 shadow-inner">
                        {[
                            "Unlimited Projects", "Advanced AI Insights", 
                            "Team Workspaces", "Larger Storage", 
                            "Export to LaTeX/BibTeX", "Priority Support"
                        ].map((feature, idx) => (
                            <div key={idx} className="flex items-center gap-3">
                                <span className="material-symbols-outlined text-primary text-xl">check_circle</span>
                                <span className="font-display text-text-main/80 text-lg">{feature}</span>
                            </div>
                        ))}
                    </div>

                    {/* "限时免费" Stamp Effect */}
                    <div className="absolute top-12 right-12 md:right-24 rotate-12 opacity-90 pointer-events-none hidden md:block">
                        <div className="w-28 h-28 rounded-full border-[3px] border-accent/40 p-1">
                            <div className="w-full h-full rounded-full border-2 border-dashed border-accent flex items-center justify-center">
                                <span className="font-display text-accent font-bold text-xl -rotate-6 tracking-widest">限时免费</span>
                            </div>
                        </div>
                    </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="w-full bg-[#f2ede6] border-y border-primary/10 py-24 relative overflow-hidden" id="about">
          <div className="absolute inset-0 bg-wood-grain opacity-30 mix-blend-multiply pointer-events-none"></div>
          
          <div className="max-w-[1000px] mx-auto px-6 relative z-10 flex justify-center">
            {/* Container with "花边" (Decorative border) */}
            <div className="relative w-full max-w-[800px] bg-[#fdfbf7]/80 backdrop-blur-sm border border-primary/10 p-10 md:p-16 shadow-[0_8px_30px_rgba(160,82,45,0.06)]">
                
                {/* Decorative Corner Elements - Enhanced caramel */}
                {/* Top Left */}
                <div className="absolute top-4 left-4 w-16 h-16 border-t-[3px] border-l-[3px] border-primary/30"></div>
                {/* Top Right */}
                <div className="absolute top-4 right-4 w-16 h-16 border-t-[3px] border-r-[3px] border-primary/30"></div>
                {/* Bottom Left */}
                <div className="absolute bottom-4 left-4 w-16 h-16 border-b-[3px] border-l-[3px] border-primary/30"></div>
                {/* Bottom Right */}
                <div className="absolute bottom-4 right-4 w-16 h-16 border-b-[3px] border-r-[3px] border-primary/30"></div>

                {/* Inner Pattern/Border */}
                <div className="absolute inset-6 border border-dashed border-primary/20 pointer-events-none"></div>

                <div className="text-center relative z-10 px-4 md:px-8">
                    <div className="w-16 h-16 mx-auto mb-6 rounded-full bg-primary/5 flex items-center justify-center border border-primary/10">
                       <span className="material-symbols-outlined text-4xl text-primary/60">psychology</span>
                    </div>
                    
                    <h3 className="font-display text-3xl md:text-4xl text-text-main mb-10">关于PaperViz</h3>
                    
                    <div className="prose prose-lg prose-stone mx-auto">
                      <p className="font-display text-lg md:text-xl text-text-main/70 leading-relaxed text-justify md:text-center">
                        PaperViz不仅仅是一个工具，更是具有温度的电子书房。我们希望能为您营造静谧安心阅读体验的同时，将先进的人工智能技术转化为您手边一件又一件趁手的文具，为您排忧解难的同时又不喧宾夺主，恰到好处。
                      </p>
                      
                      <div className="mt-10 pt-8 border-t border-primary/10">
                          <p className="font-wenkai text-xl md:text-2xl font-bold text-primary">
                            感谢您对Paperviz的支持，现在让我们一起开启阅读之旅吧！
                          </p>
                      </div>
                    </div>
                </div>
            </div>
          </div>
        </section>
      </main>

      <footer className="w-full bg-white/40 backdrop-blur-sm z-10 relative">
        <div className="max-w-[1200px] mx-auto px-6 py-12 flex flex-col md:flex-row items-center justify-between gap-6">
          <div className="flex items-center gap-2 text-text-main/60">
            <span className="text-sm">© 2024 PaperViz. All rights reserved.</span>
          </div>
          <div className="flex items-center gap-8">
            <a className="text-text-main/60 hover:text-primary transition-colors" href="#">
              <span className="sr-only">Twitter</span>
              <span className="material-symbols-outlined">flutter_dash</span>
            </a>
            <a className="text-text-main/60 hover:text-primary transition-colors" href="#">
              <span className="sr-only">LinkedIn</span>
              <span className="material-symbols-outlined">work</span>
            </a>
            <a className="text-text-main/60 hover:text-primary transition-colors" href="#">
              <span className="sr-only">GitHub</span>
              <span className="material-symbols-outlined">code</span>
            </a>
          </div>
          <div className="flex gap-6 text-sm font-medium font-sans">
            <a className="text-text-main/60 hover:text-primary transition-colors" href="#">Privacy Policy</a>
            <a className="text-text-main/60 hover:text-primary transition-colors" href="#">Terms of Service</a>
          </div>
        </div>
      </footer>
    </div>
  );
};

export default Landing;