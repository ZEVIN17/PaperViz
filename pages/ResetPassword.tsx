import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Logo } from '../components/Logo';

const ResetPassword: React.FC = () => {
  const navigate = useNavigate();
  const [countdown, setCountdown] = useState(0);

  // Countdown timer effect
  useEffect(() => {
    let timer: any;
    if (countdown > 0) {
      timer = setInterval(() => {
        setCountdown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(timer);
  }, [countdown]);

  const handleGetCode = () => {
    if (countdown === 0) {
      // Simulate sending code
      setCountdown(60); 
    }
  };

  return (
    <div className="min-h-screen bg-background-light flex flex-col font-display text-ink relative overflow-hidden transition-colors duration-300">
      <div className="absolute inset-0 overflow-hidden pointer-events-none z-0">
         <div className="absolute top-[15%] left-[10%] w-64 h-64 bg-accent/5 rounded-full blur-3xl animate-pulse"></div>
         <div className="absolute bottom-[20%] right-[15%] w-96 h-96 bg-primary/10 rounded-full blur-3xl"></div>
      </div>

      <header className="relative z-20 flex items-center justify-between px-6 py-6 md:px-12">
        <Logo onClick={() => navigate('/')} size="md" />
      </header>

      <main className="relative z-10 flex-grow flex items-center justify-center p-4">
        <div className="relative w-full max-w-[480px] bg-paper border border-primary/30 rounded-[2rem] shadow-2xl p-8 md:p-12 flex flex-col gap-8 transition-all duration-300">
            
            <div className="flex flex-col gap-2 text-center md:text-left">
                <button 
                    onClick={() => navigate('/')}
                    className="w-12 h-12 rounded-full bg-primary/5 hover:bg-primary/10 text-primary flex items-center justify-center mb-2 mx-auto md:mx-0 transition-all duration-200"
                    title="返回首页"
                >
                    <Icon name="home" className="text-2xl" />
                </button>
                <h2 className="text-4xl font-bold tracking-tight leading-tight">重置密钥</h2>
                <p className="text-ink/60 text-lg italic font-serif">请验证邮箱所有权以重新设置密码</p>
            </div>

            <form className="flex flex-col gap-5 mt-2" onSubmit={(e) => { e.preventDefault(); navigate('/login'); }}>
                {/* Email */}
                <div className="flex flex-col gap-2">
                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">电子邮箱</label>
                    <input 
                        type="email" 
                        placeholder="请输入您的注册邮箱" 
                        className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-2.5 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                    />
                </div>

                {/* Verification Code */}
                <div className="flex flex-col gap-2">
                    <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">验证码</label>
                    <div className="flex gap-4 items-end">
                        <input 
                            type="text" 
                            placeholder="6位数字验证码" 
                            className="flex-grow bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-2.5 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                        />
                        <button 
                            type="button" 
                            onClick={handleGetCode}
                            disabled={countdown > 0}
                            className={`shrink-0 mb-1 px-4 py-1.5 rounded text-sm font-bold font-sans tracking-wide border transition-all h-10 ${
                                countdown > 0 
                                ? 'border-gray-200 text-gray-400 cursor-not-allowed bg-gray-50' 
                                : 'border-primary/40 text-primary hover:bg-primary/5 hover:border-primary'
                            }`}
                        >
                            {countdown > 0 ? `${countdown}s` : '获取验证码'}
                        </button>
                    </div>
                </div>

                {/* New Password */}
                <div className="flex flex-col gap-2">
                    <div className="flex justify-between items-baseline">
                         <label className="text-[11px] font-bold font-sans uppercase tracking-widest text-ink/80">新密码</label>
                    </div>
                    <input 
                        type="password" 
                        placeholder="设置新安全密钥" 
                        className="w-full bg-transparent border-t-0 border-l-0 border-r-0 border-b-[1.5px] border-primary rounded-none px-0 py-2.5 font-mono text-lg text-ink placeholder:text-gray-400 focus:ring-0 focus:border-primary transition-all outline-none"
                    />
                </div>
            
                <div className="mt-6 flex flex-col items-center gap-4 w-full font-sans">
                    <button type="submit" className="w-full py-3 px-6 rounded-lg bg-primary text-white font-medium hover:bg-primary-dark transition-colors shadow-tactile active:shadow-tactile-pressed active:translate-y-[1px]">
                        确认重置
                    </button>
                    <button type="button" onClick={() => navigate('/login')} className="w-full py-3 px-6 rounded-lg border border-primary/50 text-primary font-medium hover:bg-primary/5 transition-colors">
                        返回登录
                    </button>
                </div>
            </form>

            <div className="text-center font-mono text-[10px] text-ink/40 uppercase tracking-widest">Since 2026</div>
        </div>
      </main>

      <footer className="relative z-10 py-6 text-center">
        <div className="flex justify-center gap-6 opacity-60 font-sans text-xs">
            <a href="#" className="hover:underline">隐私政策</a>
            <span>•</span>
            <a href="#" className="hover:underline">服务条款</a>
        </div>
      </footer>
    </div>
  );
};

export default ResetPassword;