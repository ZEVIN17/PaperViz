import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';
import { ReaderMode } from '../types';
import { 
  StudyAssistantPanel, 
  InspirationNotesPanel, 
  BilingualPanel, 
  VisionPanel 
} from '../components/reader/ReaderPanels';

// Reusing interfaces from Dashboard for consistent modal behavior
interface UserProfile {
    name: string;
    email: string;
    avatar: string;
}

const DEFAULT_PROFILE: UserProfile = {
    name: 'Researcher',
    email: 'edu@university.edu',
    avatar: 'https://picsum.photos/100/100'
};

const Reader: React.FC = () => {
  const navigate = useNavigate();
  const [activeMode, setActiveMode] = useState<ReaderMode>(ReaderMode.BILINGUAL); // Default to Bilingual as per new order logic? Or stick to user pref. Let's start with Bilingual as first item.
  
  // --- Modal & Profile State (Duplicated from Dashboard for consistent behavior) ---
  const [isNotificationOpen, setIsNotificationOpen] = useState(false);
  const [isProfileOpen, setIsProfileOpen] = useState(false);
  const [activeSettingTab, setActiveSettingTab] = useState('general');
  const [userProfile, setUserProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const [tempProfile, setTempProfile] = useState<UserProfile>(DEFAULT_PROFILE);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
      const stored = localStorage.getItem('paperVizUser');
      if (stored) {
          try {
              const data = JSON.parse(stored);
              setUserProfile(data);
          } catch (e) {
              console.error("Failed to parse user profile in Reader", e);
          }
      }
  }, []);

  const handleOpenProfile = () => {
      setTempProfile({...userProfile});
      setIsProfileOpen(true);
  };

  const handleSaveProfile = () => {
      setUserProfile(tempProfile);
      localStorage.setItem('paperVizUser', JSON.stringify(tempProfile));
      setIsProfileOpen(false);
  };

  const handleAvatarUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
      if (e.target.files && e.target.files[0]) {
          const reader = new FileReader();
          reader.onload = (event) => {
              if (event.target?.result) {
                  setTempProfile(prev => ({ ...prev, avatar: event.target!.result as string }));
              }
          };
          reader.readAsDataURL(e.target.files[0]);
      }
  };

  // Helper to render specific content for Profile Modal
  const renderSettingsContent = () => {
    switch (activeSettingTab) {
        case 'general':
        return (
            <div className="space-y-8 max-w-lg animate-fade-in-up">
            {/* Profile Picture & Name */}
            <div>
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">个人资料</label>
                <div className="flex items-center gap-6">
                    <div 
                        className="relative group cursor-pointer w-20 h-20"
                        onClick={() => fileInputRef.current?.click()}
                    >
                        <div className="w-full h-full rounded-full bg-gray-100 overflow-hidden border-2 border-white shadow-md">
                            <img src={tempProfile.avatar} alt="Avatar" className="w-full h-full object-cover" />
                        </div>
                        <div className="absolute inset-0 bg-black/40 rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                            <Icon name="upload" className="text-white" />
                        </div>
                        <input 
                            type="file" 
                            ref={fileInputRef} 
                            onChange={handleAvatarUpload} 
                            accept="image/*" 
                            className="hidden" 
                        />
                    </div>
                    <div className="flex-1 space-y-3">
                        <div className="flex flex-col gap-1">
                            <label className="text-xs text-gray-500 font-bold uppercase font-sans">显示名称</label>
                            <input 
                                type="text" 
                                value={tempProfile.name} 
                                onChange={(e) => setTempProfile({...tempProfile, name: e.target.value})}
                                className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 bg-gray-50 focus:bg-white transition-colors font-sans" 
                            />
                        </div>
                        <p className="text-xs text-gray-400 font-sans">仅用于显示，不作为登录凭证。</p>
                    </div>
                </div>
            </div>

            {/* Notifications */}
            <div className="border-t border-gray-100 pt-6">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">通知偏好</label>
                <div className="space-y-4">
                    <div className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer border border-transparent hover:border-gray-100">
                        <input type="checkbox" defaultChecked className="mt-1 rounded text-primary focus:ring-primary border-gray-300" />
                        <div>
                            <div className="text-sm font-bold text-ink font-sans">功能更新</div>
                            <p className="text-xs text-gray-500 mt-0.5 font-sans">第一时间获取新功能上线通知。</p>
                        </div>
                    </div>
                    <div className="flex items-start gap-3 p-3 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer border border-transparent hover:border-gray-100">
                        <input type="checkbox" defaultChecked className="mt-1 rounded text-primary focus:ring-primary border-gray-300" />
                        <div className="flex-1">
                            <div className="flex items-center gap-2">
                                <div className="text-sm font-bold text-ink font-sans">研读周报</div>
                                <span className="text-[10px] font-bold bg-primary/10 text-primary px-1.5 py-0.5 rounded border border-primary/20 uppercase font-sans">Coming Soon</span>
                            </div>
                            <p className="text-xs text-gray-500 mt-0.5 font-sans">每周一发送您的阅读进度与洞察汇总。</p>
                        </div>
                    </div>
                </div>
            </div>
            </div>
        );
        case 'account':
        return (
            <div className="space-y-8 max-w-lg animate-fade-in-up">
            {/* Account Info */}
            <div>
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">登录账号</label>
                <div className="flex flex-col gap-1">
                        <input type="email" value={tempProfile.email} disabled className="w-full border-gray-200 rounded-lg text-sm bg-gray-100 text-gray-500 px-3 py-2 cursor-not-allowed font-sans" />
                        <p className="text-xs text-gray-400 mt-1 font-sans">如需更改绑定邮箱，请联系管理员。</p>
                </div>
            </div>

            {/* Password */}
            <div className="border-t border-gray-100 pt-6">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">安全设置</label>
                <div className="space-y-4">
                    <div className="flex flex-col gap-1">
                        <label className="text-xs text-gray-500 font-bold uppercase font-sans">当前密码</label>
                        <input type="password" placeholder="••••••••" className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 font-sans" />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs text-gray-500 font-bold uppercase font-sans">新密码</label>
                        <input type="password" placeholder="设置新密码" className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 font-sans" />
                    </div>
                    <div className="flex flex-col gap-1">
                        <label className="text-xs text-gray-500 font-bold uppercase font-sans">确认新密码</label>
                        <input type="password" placeholder="再次输入新密码" className="w-full border-gray-300 rounded-lg text-sm focus:ring-primary focus:border-primary px-3 py-2 font-sans" />
                    </div>
                    <button onClick={() => navigate('/reset-password')} className="mt-2 text-sm text-primary font-bold hover:underline self-start font-sans">忘记密码?</button>
                </div>
            </div>
            </div>
        );
        case 'billing':
        return (
            <div className="space-y-8 animate-fade-in-up">
                {/* Current Plan */}
                <div>
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">当前订阅</label>
                <div className="bg-gradient-to-br from-primary/5 to-primary/10 rounded-xl p-6 border border-primary/20 relative overflow-hidden">
                    <div className="absolute right-0 top-0 p-4 opacity-10">
                        <Icon name="verified" className="text-8xl text-primary" />
                    </div>
                    <div className="relative z-10">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="bg-primary text-white text-[10px] font-bold px-2 py-0.5 rounded-full uppercase tracking-wider font-sans">Current</span>
                            <h3 className="text-xl font-bold text-primary font-display">Scholar Pro (Beta)</h3>
                        </div>
                        <div className="text-3xl font-bold text-ink mb-1 font-display">Free</div>
                        <p className="text-sm text-gray-600 mb-4 font-sans">Limited time offer for early adopters.</p>
                        <div className="flex flex-col gap-2 mb-6">
                            <div className="flex items-center gap-2 text-sm text-gray-700 font-sans">
                                <Icon name="check_circle" className="text-primary text-[16px]" />
                                <span>Unlimited Projects</span>
                            </div>
                            <div className="flex items-center gap-2 text-sm text-gray-700 font-sans">
                                <Icon name="check_circle" className="text-primary text-[16px]" />
                                <span>Advanced AI Insights</span>
                            </div>
                        </div>
                        <button className="bg-white text-primary border border-primary/20 px-4 py-2 rounded-lg text-sm font-bold shadow-sm hover:bg-primary/5 transition-colors font-sans">
                            Manage Subscription
                        </button>
                    </div>
                </div>
                </div>

                {/* Available Plans */}
                <div className="border-t border-gray-100 pt-6">
                <label className="block text-sm font-bold text-gray-700 mb-4 font-sans">升级方案</label>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {/* Plan A */}
                    <div className="border border-gray-200 rounded-xl p-5 hover:border-primary/50 transition-colors cursor-pointer group bg-white">
                        <div className="flex justify-between items-start mb-2">
                            <h4 className="font-bold text-ink font-sans">Researcher Plus</h4>
                            <Icon name="radio_button_unchecked" className="text-gray-300 group-hover:text-primary transition-colors" />
                        </div>
                        <div className="text-2xl font-bold text-ink mb-2 font-display">$9.9<span className="text-sm text-gray-400 font-normal font-sans">/mo</span></div>
                        <p className="text-xs text-gray-500 leading-relaxed font-sans">For power users needing API access and team collaboration features.</p>
                    </div>
                    {/* Plan B */}
                    <div className="border border-gray-200 rounded-xl p-5 hover:border-primary/50 transition-colors cursor-pointer group bg-white opacity-60">
                        <div className="flex justify-between items-start mb-2">
                            <h4 className="font-bold text-ink font-sans">Lab Enterprise</h4>
                            <span className="bg-gray-100 text-gray-500 text-[10px] px-1.5 py-0.5 rounded font-bold uppercase font-sans">Coming Soon</span>
                        </div>
                        <div className="text-2xl font-bold text-ink mb-2 font-display">Contact</div>
                        <p className="text-xs text-gray-500 leading-relaxed font-sans">Custom solutions for research labs and universities.</p>
                    </div>
                </div>
                </div>
            </div>
        );
        default:
        return null;
    }
  };

  // Render the appropriate panel based on state
  const renderRightPanel = () => {
    switch (activeMode) {
      case ReaderMode.ASSISTANT: return <StudyAssistantPanel />;
      case ReaderMode.NOTES: return <InspirationNotesPanel />;
      // case ReaderMode.TRAJECTORY: return <TrajectoryPanel />; // Removed
      case ReaderMode.BILINGUAL: return <BilingualPanel />;
      case ReaderMode.VISION: return <VisionPanel />;
      default: return <StudyAssistantPanel />;
    }
  };

  // Shared button class for uniformity
  const sidebarBtnClass = (isActive: boolean) => `
    group relative w-12 h-12 lg:w-14 lg:h-14 flex items-center justify-center rounded-[16px] transition-all duration-300
    ${isActive ? 'bg-primary shadow-lg scale-110' : 'hover:bg-white hover:shadow-md'}
  `;

  const sidebarIconClass = (isActive: boolean) => `
    text-[24px] lg:text-[28px] transition-colors
    ${isActive ? 'text-white' : 'text-gray-400 group-hover:text-primary'}
  `;

  return (
    <div className="h-screen flex flex-col overflow-hidden bg-background-light">
      {/* Top Navigation Bar */}
      <header className="flex items-center justify-between whitespace-nowrap border-b border-solid border-[#e6e2df] px-6 py-3 bg-white z-20 shadow-sm relative h-16 shrink-0">
        <div className="flex items-center gap-4 text-ink">
          <Logo size="sm" />
          <div className="hidden md:flex items-center gap-2 ml-4 pl-4 border-l border-gray-200">
            <span className="text-sm text-gray-500 font-medium font-sans cursor-pointer hover:text-primary" onClick={() => navigate('/dashboard')}>工作台</span>
            <Icon name="chevron_right" className="text-[14px] text-gray-400" />
            <span className="text-sm text-primary font-bold truncate max-w-[300px] font-display">Attention Is All You Need</span>
          </div>
        </div>
        
        <div className="flex items-center gap-4">
            <button 
                onClick={() => setIsNotificationOpen(true)}
                className="w-9 h-9 rounded-full bg-white shadow-sm border border-gray-200 flex items-center justify-center text-gray-600 hover:text-primary transition-colors"
            >
                <div className="relative">
                    <Icon name="notifications" className="text-[20px]" />
                    <div className="absolute top-0 right-0 w-2 h-2 bg-accent rounded-full border border-white"></div>
                </div>
            </button>
            <div 
                onClick={handleOpenProfile}
                className="w-9 h-9 rounded-full bg-gray-200 border border-gray-200 overflow-hidden cursor-pointer hover:scale-105 transition-transform"
            >
                <img src={userProfile.avatar} className="w-full h-full object-cover" alt="Profile" />
            </div>
        </div>
      </header>

      <main className="flex flex-1 overflow-hidden relative">
        {/* LEFT PANEL: PDF VIEWER (Static Mockup) */}
        {/* Width updated to 45% */}
        <section className="hidden md:flex flex-col w-[45%] h-full border-r border-[#e6e2df] bg-background-light relative overflow-hidden group">
            {/* Zoom Controls Overlay */}
            <div className="absolute top-4 left-1/2 -translate-x-1/2 z-10 flex gap-1 bg-white shadow-[0_4px_12px_rgba(0,0,0,0.08)] rounded-full px-2 py-1.5 opacity-0 group-hover:opacity-100 transition-opacity duration-300 border border-gray-100">
                <Icon name="zoom_out" className="text-[18px] p-1.5 rounded-full hover:bg-gray-100 cursor-pointer" />
                <span className="text-xs font-medium self-center px-1 text-gray-500 font-sans">100%</span>
                <Icon name="zoom_in" className="text-[18px] p-1.5 rounded-full hover:bg-gray-100 cursor-pointer" />
            </div>

            <div className="flex-1 overflow-y-auto p-8 relative">
                <div className="max-w-[800px] mx-auto bg-white shadow-sm min-h-[1200px] relative">
                    <div className="absolute inset-0 bg-paper-noise opacity-30 pointer-events-none"></div>
                    <div className="p-12 md:p-16 text-ink">
                        <div className="text-xs font-bold uppercase tracking-widest text-gray-400 mb-8 border-b border-gray-100 pb-2 font-sans">Journal of Computational Linguistics • Vol 43</div>
                        <h1 className="text-3xl font-bold mb-4 leading-tight font-display">Attention Is All You Need</h1>
                        <p className="text-sm italic text-gray-600 mb-8 font-display">Ashish Vaswani, Noam Shazeer, Niki Parmar, Jakob Uszkoreit, Llion Jones, Aidan N. Gomez, Łukasz Kaiser, Illia Polosukhin</p>
                        
                        <div className="w-full mb-8">
                             <h3 className="text-sm font-bold uppercase tracking-wider mb-2 text-primary font-sans">Abstract</h3>
                             <p className="text-sm leading-relaxed text-justify text-gray-800 font-display">
                                 The dominant sequence transduction models are based on complex recurrent or convolutional neural networks that include an encoder and a decoder. The best performing models also connect the encoder and decoder through an attention mechanism. We propose a new simple network architecture, the Transformer, based solely on attention mechanisms, dispensing with recurrence and convolutions entirely.
                             </p>
                        </div>

                        <div className="columns-2 gap-8 text-sm leading-relaxed text-justify text-gray-800 font-display">
                            <p className="mb-4">
                                <span className="float-left text-4xl font-bold text-primary mr-2 leading-[0.8] font-display">R</span>ecurrent neural networks, long short-term memory and gated recurrent neural networks in particular, have been firmly established as state of the art approaches in sequence modeling.
                            </p>
                            <p className="mb-4 relative">
                                <span className="absolute -left-2 top-0 bottom-0 w-1 bg-primary/20 rounded-full"></span>
                                Numerous efforts have since continued to push the boundaries of recurrent language models and encoder-decoder architectures.
                            </p>
                            <p className="mb-4">
                                Aligned the positions to steps in computation time, they generate a sequence of hidden states h<sub>t</sub>, as a function of the previous hidden state h<sub>t-1</sub>.
                            </p>
                            <p>
                                Attention mechanisms have become an integral part of compelling sequence modeling and transduction models in various tasks.
                            </p>
                        </div>

                        {/* Figure Placeholder */}
                        <div className="mt-8 mb-4 border-t border-b border-gray-100 py-4 flex justify-center">
                            <div className="w-3/4 aspect-[2/1] bg-gray-50 rounded relative overflow-hidden border border-gray-100 flex items-center justify-center">
                                <span className="text-xs text-gray-400 italic font-sans">[Figure 1: The Transformer]</span>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </section>

        {/* RIGHT PANEL: DYNAMIC CONTENT */}
        {/* Width updated to 50% */}
        <section className="flex flex-col w-full md:w-[50%] h-full bg-background-light relative border-r border-[#e6e2df]">
           {renderRightPanel()}
        </section>

        {/* RIGHT SIDEBAR: NAVIGATION */}
        {/* Width updated to 5%, added min-w to prevent button overlap */}
        <aside className="hidden md:flex flex-col w-[5%] h-full bg-background-light border-l border-[#e6e2df] py-6 items-center z-20 shadow-[-4px_0_15px_rgba(0,0,0,0.02)] min-w-[70px]">
            <div className="flex flex-col gap-10 w-full px-2 items-center">
                
                {/* 1. Bilingual Lens (双语透镜) */}
                <button 
                  onClick={() => setActiveMode(ReaderMode.BILINGUAL)}
                  className={sidebarBtnClass(activeMode === ReaderMode.BILINGUAL)}
                >
                   {activeMode === ReaderMode.BILINGUAL && <div className="absolute inset-[2px] border border-white/20 rounded-[14px] pointer-events-none"></div>}
                   <Icon name="translate" className={sidebarIconClass(activeMode === ReaderMode.BILINGUAL)} />
                   <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans">双语透镜</div>
                </button>

                {/* 2. Inspiration Notes (灵感便笺) */}
                <button 
                  onClick={() => setActiveMode(ReaderMode.NOTES)}
                  className={sidebarBtnClass(activeMode === ReaderMode.NOTES)}
                >
                    {activeMode === ReaderMode.NOTES && <div className="absolute inset-[2px] border border-white/20 rounded-[14px] pointer-events-none"></div>}
                    <Icon name="edit_note" className={sidebarIconClass(activeMode === ReaderMode.NOTES)} />
                    <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans">灵感便笺</div>
                </button>

                {/* 3. Study Assistant (研读助手) */}
                <button 
                  onClick={() => setActiveMode(ReaderMode.ASSISTANT)}
                  className={sidebarBtnClass(activeMode === ReaderMode.ASSISTANT)}
                >
                    {activeMode === ReaderMode.ASSISTANT && <div className="absolute inset-[2px] border border-white/20 rounded-[14px] pointer-events-none"></div>}
                    <Icon name="psychology" className={sidebarIconClass(activeMode === ReaderMode.ASSISTANT) + (activeMode === ReaderMode.ASSISTANT ? ' filled' : '')} />
                    <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans">研读助手</div>
                </button>

                {/* 4. Vision (论文视界) */}
                <button 
                  onClick={() => setActiveMode(ReaderMode.VISION)}
                  className={sidebarBtnClass(activeMode === ReaderMode.VISION)}
                >
                    {activeMode === ReaderMode.VISION && <div className="absolute inset-[2px] border border-white/20 rounded-[14px] pointer-events-none"></div>}
                    <Icon name="visibility" className={sidebarIconClass(activeMode === ReaderMode.VISION) + (activeMode === ReaderMode.VISION ? ' filled' : '')} />
                     <div className="absolute right-full mr-4 bg-ink text-white text-xs px-2 py-1 rounded opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 font-sans">论文视界</div>
                </button>
            </div>

            <div className="mt-auto flex flex-col gap-4 w-full px-3">
                 {/* Removed Help Button */}
            </div>
        </aside>

        {/* Mobile Warning */}
        <div className="md:hidden absolute inset-0 bg-background-light z-50 flex flex-col items-center justify-center p-8 text-center">
            <Icon name="desktop_windows" className="text-primary text-6xl mb-4" />
            <h2 className="text-2xl font-bold mb-2 font-display">Desktop View Required</h2>
            <p className="text-gray-600 font-sans">The Research Reader interface is optimized for larger screens.</p>
        </div>
      </main>

      {/* --- NOTIFICATION MODAL --- */}
      {isNotificationOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={() => setIsNotificationOpen(false)}></div>
            <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl overflow-hidden relative z-10 animate-fade-in-up">
                <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-gray-50/50">
                    <h3 className="text-lg font-bold text-ink font-display">通知中心</h3>
                    <button onClick={() => setIsNotificationOpen(false)} className="text-gray-400 hover:text-ink">
                        <Icon name="close" className="text-xl" />
                    </button>
                </div>
                <div className="p-0 max-h-[400px] overflow-y-auto">
                    {[
                        { title: '欢迎加入 PaperViz', content: '开启您的深度研读之旅。我们为您准备了新手指南，点击查看。', time: '刚刚', new: true },
                        { title: '系统更新 (Beta 2.0)', content: 'PaperViz 已更新至 Beta 2.0 版本，新增了双语对照与智能伴读功能。', time: '2小时前', new: false },
                    ].map((item, idx) => (
                        <div key={idx} className={`p-4 border-b border-gray-50 hover:bg-gray-50 transition-colors flex gap-3 ${item.new ? 'bg-primary/5' : ''}`}>
                            <div className="mt-1">
                                <div className={`w-2 h-2 rounded-full ${item.new ? 'bg-accent' : 'bg-gray-300'}`}></div>
                            </div>
                            <div>
                                <h4 className="text-sm font-bold text-ink mb-1 font-sans">{item.title}</h4>
                                <p className="text-sm text-gray-600 leading-relaxed mb-2 font-sans">{item.content}</p>
                                <span className="text-xs text-gray-400 font-sans">{item.time}</span>
                            </div>
                        </div>
                    ))}
                </div>
                <div className="p-3 bg-gray-50 text-center border-t border-gray-100">
                    <button className="text-xs text-primary font-bold hover:underline font-sans">查看全部历史通知</button>
                </div>
            </div>
        </div>
      )}

      {/* --- USER PROFILE SETTINGS MODAL (Apple Style) --- */}
      {isProfileOpen && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
            <div className="absolute inset-0 bg-ink/30 backdrop-blur-sm transition-opacity" onClick={() => setIsProfileOpen(false)}></div>
            <div className="bg-white w-full max-w-4xl h-[600px] rounded-xl shadow-2xl overflow-hidden relative z-10 flex animate-fade-in-up">
                {/* Sidebar */}
                <div className="w-64 bg-gray-50 border-r border-gray-200 flex flex-col">
                    <div className="p-6 border-b border-gray-200/50">
                        <div className="flex items-center gap-3 mb-1">
                            <div className="w-10 h-10 rounded-full bg-gray-200 overflow-hidden shadow-sm">
                                <img src={userProfile.avatar} alt="Avatar" className="w-full h-full object-cover" />
                            </div>
                            <div>
                                <div className="font-bold text-sm text-ink font-sans">{userProfile.name}</div>
                                <div className="text-xs text-gray-500 font-sans">{userProfile.email}</div>
                            </div>
                        </div>
                    </div>
                    <div className="flex-1 p-3 flex flex-col gap-1 font-sans">
                         {[
                             { id: 'general', label: '通用设置', icon: 'settings' },
                             { id: 'account', label: '账号与安全', icon: 'shield' },
                             { id: 'billing', label: '订阅管理', icon: 'credit_card' },
                         ].map(item => (
                             <button 
                                key={item.id}
                                onClick={() => setActiveSettingTab(item.id)}
                                className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${activeSettingTab === item.id ? 'bg-white shadow-sm text-primary' : 'text-gray-600 hover:bg-gray-100'}`}
                             >
                                 <Icon name={item.icon} className="text-[18px]" />
                                 {item.label}
                             </button>
                         ))}
                    </div>
                    <div className="p-4 border-t border-gray-200 font-sans">
                        <button onClick={() => navigate('/')} className="flex items-center gap-2 text-sm text-red-600 font-medium hover:bg-red-50 w-full px-3 py-2 rounded-lg transition-colors">
                            <Icon name="logout" className="text-[18px]" />
                            退出登录
                        </button>
                    </div>
                </div>

                {/* Content Area */}
                <div className="flex-1 flex flex-col bg-white">
                    <div className="px-8 py-5 border-b border-gray-100 flex justify-between items-center">
                        <h2 className="text-xl font-bold text-ink font-display">
                            {activeSettingTab === 'general' && '通用设置'}
                            {activeSettingTab === 'account' && '账号与安全'}
                            {activeSettingTab === 'billing' && '订阅管理'}
                        </h2>
                        <button onClick={() => setIsProfileOpen(false)} className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center text-gray-500 hover:bg-gray-200 transition-colors">
                            <Icon name="close" className="text-lg" />
                        </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-8">
                         {renderSettingsContent()}
                    </div>
                    
                    {/* Common Action Bar for General & Account tabs */}
                    {activeSettingTab !== 'billing' && (
                        <div className="px-8 py-4 border-t border-gray-100 flex justify-end gap-3 bg-gray-50/30 font-sans">
                            <button onClick={() => setIsProfileOpen(false)} className="px-4 py-2 rounded-lg text-gray-600 text-sm font-medium hover:bg-gray-100">取消</button>
                            <button 
                                onClick={handleSaveProfile}
                                className="px-4 py-2 rounded-lg bg-primary text-white text-sm font-bold shadow-sm hover:bg-primary-dark"
                            >
                                保存更改
                            </button>
                        </div>
                    )}
                </div>
            </div>
        </div>
      )}
    </div>
  );
};

export default Reader;